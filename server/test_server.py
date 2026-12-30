import asyncio
import json
import os
import threading
import unittest
from contextlib import ExitStack, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient

from main import app, RoomModel

ROOM = "demo_one_12345678"
OTHER = "demo_two_12345678"
MODEL_ENV = {
    "DESKBANDIT_LLM_BASE_URL": "https://api.example.test/v1",
    "DESKBANDIT_LLM_MODEL": "room-test",
    "DESKBANDIT_LLM_API_KEY": "model-secret-test",
}


class EnvironmentTests(unittest.TestCase):
    def test_version_matches_desktop(self):
        manifest = Path(__file__).resolve().parents[1] / "package.json"
        if not manifest.is_file():
            self.skipTest("Desktop project is not present in a standalone server deployment")
        self.assertEqual(app.version, json.loads(manifest.read_text(encoding="utf-8"))["version"])

    def test_env_beside_app_and_process_override(self):
        with TemporaryDirectory() as folder, patch.dict(os.environ), patch("main.__file__", str(Path(folder) / "main.py")):
            for name in MODEL_ENV:
                os.environ.pop(name, None)
            os.environ.pop("DESKBANDIT_ROOM_CODES", None)
            os.environ.pop("DESKBANDIT_MAX_USERS", None)
            os.environ.pop("DESKBANDIT_MAX_ROOMS", None)
            os.environ.pop("DESKBANDIT_DYNAMIC_LLM", None)
            Path(folder, ".env").write_text(
                f"DESKBANDIT_ROOM_CODES={ROOM},{OTHER}\n"
                "DESKBANDIT_MAX_USERS=3\n"
                "DESKBANDIT_LLM_API_KEY='test-$key'\n"
                "DESKBANDIT_LLM_BASE_URL=https://example.test/v1\n"
                "DESKBANDIT_LLM_MODEL=file-model\n",
                encoding="utf-8",
            )
            os.environ["DESKBANDIT_LLM_MODEL"] = "override"
            with TestClient(app) as client:
                self.assertEqual(set(app.state.rooms), {ROOM, OTHER})
                self.assertEqual(client.get("/capabilities").json(), {"serverAI": True, "dynamicAI": False, "capacity": 3})
                model = app.state.rooms[ROOM].model
                self.assertEqual(model.headers["Authorization"], "Bearer test-$key")
                self.assertEqual(model.model, "override")

    def test_fixed_only_and_explicit_dynamic_model(self):
        with patch("main.dotenv_values", return_value={}), patch.dict(os.environ, MODEL_ENV,
                DESKBANDIT_ROOM_CODES=ROOM, DESKBANDIT_MAX_USERS="10", DESKBANDIT_MAX_ROOMS="0",
                DESKBANDIT_DYNAMIC_LLM="1"):
            create = dict(type="create", name="阿星", pet="栗子", ai=True, serverAI=True)
            with TestClient(app) as client, client.websocket_connect("/ws") as ws:
                self.assertFalse(client.get("/capabilities").json()["dynamicAI"])
                ws.send_json(create)
                with self.assertRaises(WebSocketDisconnect) as error:
                    ws.receive_json()
                self.assertEqual(error.exception.code, 4412)
            os.environ.update(DESKBANDIT_ROOM_CODES="", DESKBANDIT_MAX_ROOMS="1")
            with TestClient(app) as client, client.websocket_connect("/ws") as ws:
                self.assertTrue(client.get("/capabilities").json()["dynamicAI"])
                ws.send_json(create)
                self.assertTrue(ws.receive_json()["members"][0]["serverAI"])


class RoomTestCase(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, DESKBANDIT_ROOM_CODES=f"{ROOM},{OTHER}", DESKBANDIT_MAX_ROOMS="100",
                                     DESKBANDIT_DYNAMIC_LLM="0"))
        os.environ.pop("DESKBANDIT_MAX_USERS", None)
        self.enterContext(patch('main.dotenv_values', return_value={}))
        self.enterContext(patch.dict(os.environ, {key: "" for key in MODEL_ENV}))
        self.configure_model()
        self.client = self.enterContext(TestClient(app))

    def configure_model(self):
        pass

    @contextmanager
    def join(self, name="阿星", pet="栗子", ai=True, code=ROOM, server=False):
        with self.client.websocket_connect("/ws") as ws:
            ws.send_json(dict(type="join", name=name, pet=pet, ai=ai, code=code, serverAI=server))
            yield ws, ws.receive_json()

    @contextmanager
    def pair(self, second_ai=True, server=False):
        with self.join(server=server) as (a, waiting), self.join("小林", "团子", second_ai, server=server) as (b, room):
            self.assertEqual(len(waiting["members"]), 1)
            self.assertEqual(a.receive_json(), dict(room, self=1))
            self.assertEqual(room["self"], 2)
            self.assertNotIn(ROOM, str(room))
            yield a, b, room["pair"]


class RelayTests(RoomTestCase):
    def test_invitation_page_never_returns_room_credentials(self):
        page = self.client.get("/invite")
        self.assertEqual(page.status_code, 200)
        self.assertIn("text/html", page.headers["content-type"])
        self.assertIn("deskbandit://join?link=", page.text)
        self.assertNotIn(ROOM, page.text)
        self.assertNotIn(OTHER, page.text)
        self.assertNotIn("{{nonce}}", page.text)
        self.assertEqual(page.headers["referrer-policy"], "no-referrer")
        self.assertEqual(page.headers["cache-control"], "no-store")
        policy = page.headers["content-security-policy"]
        self.assertIn("frame-ancestors 'none'", policy)
        self.assertNotEqual(policy, self.client.get("/invite").headers["content-security-policy"])

    def test_health_and_join(self):
        self.assertEqual(self.client.get("/health").json(), {"status": "ok"})
        self.assertEqual(self.client.get("/capabilities").json(), {"serverAI": False, "dynamicAI": False, "capacity": 10})
        for args, code in [({"pet": " "}, 4400), ({"name": "a\nb"}, 4400),
                           ({"code": "x" * 16}, 4403), ({"server": True}, 4411)]:
            with self.assertRaises(WebSocketDisconnect) as result, self.join(**args):
                self.fail("joined")
            self.assertEqual(result.exception.code, code)
        with self.join():
            with self.assertRaises(WebSocketDisconnect) as result, self.join("阿远"):
                self.fail("duplicate pet")
            self.assertEqual(result.exception.code, 4410)

    def test_ten_users_broadcast_and_reuse_vacated_seat(self):
        with ExitStack() as stack:
            sockets = []
            for i in range(10):
                ws, roster = stack.enter_context(self.join(f"用户{i}", f"班迪{i}"))
                self.assertEqual(roster["capacity"], 10)
                for seat, existing in enumerate(sockets, 1):
                    self.assertEqual(existing.receive_json(), dict(roster, self=seat))
                sockets.append(ws)
            with self.assertRaises(WebSocketDisconnect) as result, self.join("第十一人", "乐乐"):
                self.fail("room over capacity")
            self.assertEqual(result.exception.code, 4409)
            for ws in sockets:
                ws.send_json(dict(type="chat", pair=roster["pair"], text="报到", ask=False))
            events = [sockets[0].receive_json() for _ in sockets]
            self.assertEqual({e["sender"] for e in events}, set(range(1, 11)))
            for ws in sockets[1:]:
                self.assertEqual([ws.receive_json() for _ in sockets], events)
            sockets.pop(4).close()
            for ws in sockets:
                self.assertEqual(len(ws.receive_json()["members"]), 9)
            new, fresh = stack.enter_context(self.join("后来者", "新班迪"))
            self.assertEqual(fresh["self"], 5)
            sockets[0].send_json(dict(type="sticker", pair=roster["pair"], sticker=2))
            sockets[0].send_json(dict(type="action", pair=fresh["pair"], action="hug"))
            self.assertEqual(new.receive_json()["action"], "hug")
            self.assertFalse(app.state.rooms[ROOM].history)

    def test_only_named_pet_can_reply(self):
        with self.pair() as (a, b, _), self.join("小夏", "小熊") as (c, room):
            a.receive_json()
            b.receive_json()
            a.send_json(dict(type="chat", pair=room["pair"], text="在吗", ask=True, target=3))
            question = a.receive_json()
            self.assertEqual(question["target"], 3)
            self.assertEqual(question, b.receive_json())
            self.assertEqual(question, c.receive_json())
            reply = dict(type="ai", replyTo=question["id"], pair=room["pair"], text="在", action="greet")
            c.send_json(reply)
            for ws in (a, b, c):
                self.assertEqual(ws.receive_json()["sender"], 3)
            b.send_json(reply)
            with self.assertRaises(WebSocketDisconnect) as error:
                b.receive_json()
            self.assertEqual(error.exception.code, 4400)

    def test_slow_local_reply_after_invitation_burst(self):
        with self.pair() as (a, b, pair):
            questions = []
            for i in range(9):
                a.send_json(dict(type="chat", pair=pair, text=f"问题{i}", ask=True, target=2))
                questions.append(a.receive_json()["id"])
                self.assertEqual(b.receive_json()["id"], questions[-1])
            for reply_to in (questions[0], questions[-1]):
                b.send_json(dict(type="ai", pair=pair, replyTo=reply_to, text="在", action="greet"))
            latest = a.receive_json()
            self.assertEqual(latest.get("replyTo"), questions[-1])
            self.assertEqual(b.receive_json(), latest)

    def test_concurrent_chat_ai_sticker_and_action(self):
        with self.pair() as (a, b, pair):
            for ws in (a, b):
                ws.send_json(dict(type="chat", text=" 大家好 ", pair=pair, ask=True))
            chats = [a.receive_json(), a.receive_json()]
            self.assertEqual(chats, [b.receive_json(), b.receive_json()])
            self.assertEqual({event["sender"] for event in chats}, {1, 2})
            self.assertEqual(chats[0]["text"], "大家好")
            for sender, ws in enumerate((a, b), 1):
                ws.send_json(dict(type="ai", replyTo=chats[0]["id"], pair=pair, text="你好！", action="greet"))
                self.assertEqual(a.receive_json(), dict(b.receive_json(), sender=sender))
            for data in [dict(type="sticker", sticker=12), dict(type="action", action="hug")]:
                b.send_json(dict(data, pair=pair))
                event = a.receive_json()
                self.assertEqual(event, b.receive_json())
                self.assertEqual(event, dict(data, id=event["id"], sender=2, pair=pair))
            a.send_json(dict(type="ai", pair=pair, replyTo=chats[0]["id"], text="重复", action="hug"))
            self.assertEqual(len(b.receive_json()["members"]), 1)

    def test_isolation_and_replacement(self):
        with self.join() as (a, _), self.join(code=OTHER) as (other, _):
            with self.join("小林", "团子") as (b, room):
                a.receive_json()
                a.send_json(dict(type="chat", pair=room["pair"], text="第一场", ask=True))
                self.assertEqual(a.receive_json(), b.receive_json())
                # Wait for the leave broadcast before TestClient cancels the socket task.
                b.close()
                self.assertEqual(len(a.receive_json()["members"]), 1)
            with self.join("新朋友", "花花") as (c, fresh):
                a.receive_json()
                a.send_json(dict(type="chat", pair=room["pair"], text="迟到的消息", ask=True))
                a.send_json(dict(type="chat", pair=fresh["pair"], text="第二场", ask=False))
                self.assertEqual(c.receive_json()["text"], "第二场")
            with self.join("小林", "团子", code=OTHER):
                self.assertEqual(other.receive_json()["type"], "room")

    def test_reject_spoofing_and_invalid_frames(self):
        for data in [
            {"type": "action", "action": "sleep"},
            {"type": "sticker", "sticker": 18},
            {"type": "sticker", "sticker": True},
            {"type": "chat", "sender": 2, "text": "冒充", "ask": False},
            {"type": "chat", "text": "a" * 1001, "ask": False},
            {"type": "chat", "text": " ", "ask": False},
            {"type": "ai", "text": "未受邀", "action": "dance", "replyTo": 1},
        ]:
            with self.subTest(frame=data["type"]), self.pair(False) as (a, b, pair):
                b.send_json(dict(data, pair=pair))
                with self.assertRaises(WebSocketDisconnect) as result:
                    b.receive_json()
                self.assertEqual(result.exception.code, 4400)
                self.assertEqual(len(a.receive_json()["members"]), 1)

    def test_rate_limit(self):
        with self.pair() as (a, b, pair):
            for _ in range(20):
                a.send_json(dict(type="action", action="dance", pair=pair))
                self.assertEqual(a.receive_json(), b.receive_json())
            a.send_json(dict(type="action", action="dance", pair=pair))
            with self.assertRaises(WebSocketDisconnect) as result:
                a.receive_json()
            self.assertEqual(result.exception.code, 4429)

    def test_bad_frames_and_disabled_ai(self):
        for data, code in [(b"binary", 4400), ("{", 4400), ("字" * 3000, 1009)]:
            with self.client.websocket_connect("/ws") as ws:
                if isinstance(data, bytes):
                    ws.send_bytes(data)
                else:
                    ws.send_text(data)
                with self.assertRaises(WebSocketDisconnect) as result:
                    ws.receive_json()
                self.assertEqual(result.exception.code, code)
        with self.pair(False) as (a, b, pair):
            a.send_json(dict(type="chat", text="请班迪回答", pair=pair, ask=True))
            invitation = b.receive_json()
            self.assertEqual(a.receive_json(), invitation)
            b.send_json(dict(type="ai", text="未开启", action="greet", replyTo=invitation["id"], pair=pair))
            with self.assertRaises(WebSocketDisconnect) as result:
                b.receive_json()
            self.assertEqual(result.exception.code, 4400)


class DynamicTests(RoomTestCase):
    def configure_model(self):
        os.environ.update(DESKBANDIT_ROOM_CODES="", DESKBANDIT_MAX_ROOMS="2")

    @contextmanager
    def create(self, code=None):
        with self.client.websocket_connect("/ws") as ws:
            data = dict(type="create", name="阿星", pet="栗子", ai=False)
            if code is not None:
                data["code"] = code
            ws.send_json(data)
            yield ws, ws.receive_json()

    def test_no_preconfigured_codes_isolation_and_capacity(self):
        self.assertFalse(app.state.rooms)
        with self.create("MAPLE") as (b, second), self.create() as (a, first):
            code = first["access"]["code"]
            self.assertRegex(code, r"^[A-Z]{5}$")
            self.assertNotEqual(code, second["access"]["code"])
            self.assertEqual(second["access"]["code"], "MAPLE")
            with self.assertRaises(WebSocketDisconnect) as full, self.create():
                self.fail("too many rooms")
            self.assertEqual(full.exception.code, 4412)
            with self.join("小林", "团子", code=code) as (c, group):
                a.receive_json()
                c.send_json(dict(type="chat", pair=group["pair"], text="第一间", ask=False))
                self.assertEqual(a.receive_json()["text"], "第一间")
                b.send_json(dict(type="rotate", pair=second["pair"]))
                self.assertEqual(b.receive_json()["type"], "access")
                c.close()
                self.assertEqual(len(a.receive_json()["members"]), 1)
            a.close()
            for _ in range(100):
                if code not in app.state.rooms:
                    break
                threading.Event().wait(.01)
            self.assertNotIn(code, app.state.rooms)
            with self.assertRaises(WebSocketDisconnect) as expired, self.join(code=code):
                self.fail("empty room survived")
            self.assertEqual(expired.exception.code, 4403)
            with self.create():
                pass

    def test_owner_rotation_updates_members_without_resetting_chat(self):
        with self.create("PARTY") as (a, first):
            self.assertEqual(first["access"]["owner"], first["self"])
            a.send_json(dict(type="rotate", pair=first["pair"]))
            fresh = a.receive_json()["access"]
            self.assertEqual(fresh["roomId"], first["access"]["roomId"])
            self.assertNotEqual(fresh["roomId"], fresh["inviteId"])
            self.assertRegex(fresh["code"], r"^[A-Z]{5}$")
            self.assertNotEqual(fresh["code"], "PARTY")
            with self.assertRaises(WebSocketDisconnect) as expired, self.join(code="PARTY"):
                self.fail("old code succeeded")
            self.assertEqual(expired.exception.code, 4403)
            with self.join("小林", "团子", code=fresh["code"]) as (b, group):
                self.assertEqual(a.receive_json()["access"], fresh)
                pair = group["pair"]
                b.send_json(dict(type="rotate", pair=pair))
                self.assertEqual(b.receive_json()["reason"], "owner")
                a.send_json(dict(type="rotate", pair=first["pair"]))
                self.assertEqual(a.receive_json()["reason"], "stale")
                a.send_json(dict(type="rotate", pair=pair, code="PARTY"))
                changed = a.receive_json()
                self.assertEqual(b.receive_json(), changed)
                self.assertEqual(changed["access"]["code"], "PARTY")
                self.assertEqual(changed["access"]["roomId"], fresh["roomId"])
                self.assertNotEqual(changed["access"]["inviteId"], first["access"]["inviteId"])
                with self.client.websocket_connect("/ws") as bad:
                    bad.send_json(dict(type="join", code="PARTY", inviteId=first["access"]["inviteId"],
                                       name="新成员", pet="团团", ai=False))
                    with self.assertRaises(WebSocketDisconnect) as error:
                        bad.receive_json()
                    self.assertEqual(error.exception.code, 4403)
                a.send_json(dict(type="sticker", pair=pair, sticker=12))
                self.assertEqual(a.receive_json(), b.receive_json())
                a.close()
                new = b.receive_json()
                self.assertEqual(new["access"]["owner"], new["self"])
                with self.join(code="PARTY") as (c, last):
                    self.assertEqual(last["self"], 1)
                    self.assertEqual(b.receive_json()["access"]["owner"], 2)
                    b.send_json(dict(type="rotate", pair=last["pair"]))
                    self.assertEqual(c.receive_json(), b.receive_json())

    def test_code_collisions_and_invalid_custom_code(self):
        with self.create("PARTY") as (a, first):
            for code, reason in [("PARTY", 4413), ("short", 4400), ("ABCD", 4400), ("ABCDEF", 4400),
                                 ("HEL1O", 4400), ("A_B-Z", 4400), (ROOM, 4400)]:
                with self.assertRaises(WebSocketDisconnect) as error, self.create(code):
                    self.fail("invalid create")
                self.assertEqual(error.exception.code, reason)
            with self.create("LEMON"):
                a.send_json(dict(type="rotate", pair=first["pair"], code="LEMON"))
                self.assertEqual(a.receive_json()["reason"], "taken")
                self.assertEqual(set(app.state.rooms), {"PARTY", "LEMON"})

    def test_recycled_code_is_a_new_room_without_a_transcript(self):
        with self.create("MANGO") as (owner, first):
            with self.join("小林", "团子", code="MANGO", ai=False) as (guest, group):
                self.assertEqual(group["access"]["roomId"], first["access"]["roomId"])
                owner.receive_json()
                guest.send_json(dict(type="chat", text="只转发", pair=group["pair"], ask=False))
                self.assertEqual(owner.receive_json()["text"], "只转发")
                self.assertFalse(app.state.rooms["MANGO"].history)
        with self.create("MANGO") as (_, second):
            self.assertNotEqual(first["access"]["roomId"], second["access"]["roomId"])

    def test_random_codes_retry_collisions_and_invalid_rotations_are_rejected(self):
        with self.create("PARTY"), patch("main.secrets.choice", side_effect="PARTYABCDEABCDEFROST"):
            with self.create() as (ws, room):
                self.assertEqual(room["access"]["code"], "ABCDE")
                ws.send_json(dict(type="rotate", pair=room["pair"]))
                self.assertEqual(ws.receive_json()["access"]["code"], "FROST")
                ws.send_json(dict(type="rotate", pair=room["pair"], code="hello"))
                with self.assertRaises(WebSocketDisconnect) as error:
                    ws.receive_json()
                self.assertEqual(error.exception.code, 4400)

    def test_current_link_accepts_a_guest_and_does_not_leak_into_chat(self):
        with self.create() as (a, created), self.client.websocket_connect("/ws") as b:
            access = created["access"]
            b.send_json(dict(type="join", name="小林", pet="团子", ai=False, code=access["code"],
                             inviteId=access["inviteId"]))
            group = b.receive_json()
            self.assertEqual(group["access"], access)
            self.assertEqual(a.receive_json()["access"], access)
            b.send_json(dict(type="chat", pair=group["pair"], text="你好", ask=False))
            event = a.receive_json()
            self.assertEqual(event, b.receive_json())
            self.assertNotIn(access["code"], str(event))
            self.assertNotIn(access["inviteId"], str(event))


class ModelTests(RoomTestCase):
    def test_dynamic_rooms_cannot_use_existing_shared_model_by_default(self):
        with self.client.websocket_connect("/ws") as ws:
            ws.send_json(dict(type="create", name="阿星", pet="栗子", ai=True, serverAI=True))
            with self.assertRaises(WebSocketDisconnect) as error:
                ws.receive_json()
            self.assertEqual(error.exception.code, 4411)
            self.assertEqual(set(app.state.rooms), {ROOM, OTHER})

    def configure_model(self):
        self.enterContext(patch.dict(os.environ, MODEL_ENV))
        self.requests = []
        self.cancelled = threading.Event()

        async def mock(request):
            data = json.loads(request.content)
            self.requests.append((request, data))
            question = data["messages"][-1]["content"]
            if "等待取消" in question:
                try:
                    await asyncio.sleep(60)
                finally:
                    self.cancelled.set()
            if "错误" in question:
                return httpx.Response(401, text="private provider response")
            reply = json.dumps({"action": "sleep", "text": "你好", "memory": "private"})
            return httpx.Response(200, json={"choices": [{"message": {"content": reply}}]})

        client = httpx.AsyncClient(transport=httpx.MockTransport(mock))
        self.enterContext(patch("main.httpx.AsyncClient", return_value=client))

    def test_env_and_endpoint(self):
        self.assertIsNone(RoomModel.from_env(None, {}))
        for invalid in ["", "file:///example", "http://remote.test", "https://example.test?token=hidden"]:
            with self.assertRaises(RuntimeError):
                RoomModel.from_env(None, dict(MODEL_ENV, DESKBANDIT_LLM_BASE_URL=invalid))
        complete = "https://example.test/v1/chat/completions"
        self.assertEqual(RoomModel.from_env(None, dict(MODEL_ENV, DESKBANDIT_LLM_BASE_URL=complete)).endpoint, complete)

    def test_two_server_pets_only_answer_invitations(self):
        with self.pair(server=True) as (a, b, pair):
            a.send_json(dict(type="chat", pair=pair, text="之前的消息", ask=False))
            self.assertEqual(a.receive_json(), b.receive_json())
            self.assertFalse(self.requests)
            b.send_json(dict(type="chat", pair=pair, text="都来打招呼", ask=True))
            events = [a.receive_json() for _ in range(7)]
            self.assertEqual(events, [b.receive_json() for _ in events])
            self.assertNotIn("private", str(events))
            answers = [e for e in events if e["type"] == "ai"]
            self.assertEqual({e["sender"] for e in answers}, {1, 2})
            self.assertEqual({e["replyTo"] for e in answers}, {events[0]["id"]})
            self.assertEqual({e["action"] for e in answers}, {"reply"})
            self.assertEqual(len(self.requests), 2)
            for req, data in self.requests:
                self.assertEqual(req.headers["Authorization"], "Bearer model-secret-test")
                self.assertEqual(req.url.path, "/v1/chat/completions")
                self.assertEqual(data["model"], "room-test")
                self.assertNotIn(ROOM, str(data))
                self.assertIn("之前的消息", data["messages"][-1]["content"])
            a.send_json(dict(type="ai", replyTo=events[0]["id"], pair=pair, text="伪造回答", action="hug"))
            with self.assertRaises(WebSocketDisconnect):
                a.receive_json()

    def test_model_error_does_not_interrupt_chat(self):
        with self.join(server=True) as (a, _), self.join("同学", "毛毛", False) as (b, room):
            a.receive_json()
            b.send_json(dict(type="chat", pair=room["pair"], text="错误", ask=True))
            events = [a.receive_json() for _ in range(3)]
            self.assertEqual(events[-1]["status"], "failed")
            self.assertNotIn("private", str(events))
            self.assertEqual(events, [b.receive_json() for _ in events])
            b.send_json(dict(type="sticker", pair=room["pair"], sticker=12))
            self.assertEqual(a.receive_json()["sticker"], 12)

    def test_departure_cancels_generation_and_discards_context(self):
        with self.join(server=True) as (a, _):
            with self.join("小林", "团子", False) as (b, room):
                a.receive_json()
                b.send_json(dict(type="chat", pair=room["pair"], text="等待取消", ask=True))
                a.receive_json()
                self.assertEqual(a.receive_json()["status"], "thinking")
                a.send_json(dict(type="action", pair=room["pair"], action="dance"))
                self.assertEqual(a.receive_json()["type"], "action")
                b.close()
                self.assertEqual(len(a.receive_json()["members"]), 1)
            self.assertTrue(self.cancelled.wait(2))
            self.assertFalse(app.state.rooms[ROOM].history)
