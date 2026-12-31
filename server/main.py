"""Single-worker, in-memory relay for DeskBandit rooms."""

import asyncio
import json
import os
import re
import secrets
import tomllib
from collections import deque
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from string import ascii_uppercase
from time import monotonic
from typing import Annotated, Literal

import httpx
from dotenv import dotenv_values
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

if __package__:
    from .room_model import Gesture, RoomModel, Voice
    from .server_logging import configure_logging
else:
    from room_model import Gesture, RoomModel, Voice
    from server_logging import configure_logging

configure_logging()

CODE = r"^[A-Z]{5}$"
FIXED_CODE = r"^[A-Za-z0-9_-]{16,128}$"
INVITE_PAGE = Path(__file__).with_name("invite.html").read_text(encoding="utf-8")
Name = Annotated[str, Field(pattern=r"^[\p{L}\p{N}_·-]{1,16}$")]
Text = Annotated[str, Field(min_length=1, max_length=1000)]


class Frame(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class Identity(Frame):
    name: Name
    pet: Name
    ai: bool
    serverAI: bool = False
    voice: Voice = "playful"


class Join(Identity):
    type: Literal["join"]
    code: str = Field(pattern=rf"(?:{CODE}|{FIXED_CODE})")
    inviteId: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{16}$")


class Create(Identity):
    type: Literal["create"]
    code: str | None = Field(default=None, pattern=CODE)


handshake = TypeAdapter(Annotated[Join | Create, Field(discriminator="type")])


class Message(Frame):
    pair: int = Field(gt=0)


class Chat(Message):
    type: Literal["chat"]
    text: Text
    ask: bool
    target: int | None = Field(default=None, gt=0)


class Reply(Message):
    type: Literal["ai"]
    replyTo: int = Field(gt=0)
    text: Text
    action: Gesture


class Action(Message):
    type: Literal["action"]
    action: Gesture


class Sticker(Message):
    type: Literal["sticker"]
    sticker: int = Field(ge=1, le=17)


class Rotate(Message):
    type: Literal["rotate"]
    code: str | None = Field(default=None, pattern=CODE)


Payload = Chat | Reply | Action | Sticker
payload = TypeAdapter(Annotated[Payload | Rotate, Field(discriminator="type")])


@dataclass
class Member:
    ws: WebSocket
    name: str
    pet: str
    ai: bool
    server_ai: bool
    voice: Voice
    invitations: deque[int] = field(default_factory=lambda: deque(maxlen=8))
    expired_through: int = 0

    def invite(self, message_id: int):
        if len(self.invitations) == self.invitations.maxlen:
            self.expired_through = self.invitations[0]
        self.invitations.append(message_id)


def fresh_code(rooms: dict) -> str:
    while True:
        code = "".join(secrets.choice(ascii_uppercase) for _ in range(5))
        if code not in rooms:
            return code


class Room:
    def __init__(self, model: RoomModel | None, capacity: int, code: str, *, dynamic=False):
        self.code = code
        # This non-credential identifies a live room across invitation rotations.
        self.room_id = secrets.token_urlsafe(12) if dynamic else None
        self.invite_id = secrets.token_urlsafe(12) if dynamic else None
        self.capacity = capacity
        self.members: dict[int, Member] = {}
        self.lock = asyncio.Lock()
        self.pair = 0
        self.sequence = 0
        self.model = model
        self.history: deque[str] = deque(maxlen=12)
        self.jobs: dict[int, asyncio.Task] = {}
        self.pending: dict[int, tuple[int, list[str]]] = {}
        self.calls: deque[float] = deque(maxlen=12)

    def access(self):
        # Dict insertion order gives ownership to the longest connected member,
        # even when a new member takes a lower numbered vacant seat.
        return dict(code=self.code, inviteId=self.invite_id, roomId=self.room_id, owner=next(iter(self.members)))

    async def join(self, ws: WebSocket, hello: Join | Create) -> int:
        async with self.lock:
            # A waiting join may have raced a rotation or the last departure.
            if isinstance(hello, Join) and (ws.app.state.rooms.get(hello.code) is not self or
                                           (hello.inviteId and hello.inviteId != self.invite_id)):
                raise Reject(4403)
            if hello.serverAI and (not hello.ai or self.model is None):
                raise Reject(4411)
            if isinstance(hello, Create):
                ws.app.state.rooms[self.code] = self
            if len(self.members) >= self.capacity:
                raise Reject(4409)
            for other in self.members.values():
                if hello.name.casefold() == other.name.casefold() or hello.pet.casefold() == other.pet.casefold():
                    raise Reject(4410)
            seat = next(i for i in range(1, self.capacity + 1) if i not in self.members)
            self.members[seat] = Member(ws, hello.name, hello.pet, hello.ai, hello.serverAI, hello.voice)
            await self.presence()
            return seat

    async def leave(self, seat: int | None, ws: WebSocket):
        async with self.lock:
            if seat in self.members and self.members[seat].ws is ws:
                del self.members[seat]
                await self.presence()
            if self.invite_id and not self.members and ws.app.state.rooms.get(self.code) is self:
                del ws.app.state.rooms[self.code]

    async def broadcast(self, event: dict):
        # The room lock orders events. Fan out each event concurrently so
        # slow connections share the same timeout instead of adding up.
        async def deliver(seat: int, member: Member):
            try:
                data = dict(event, self=seat) if event["type"] == "room" else event
                await asyncio.wait_for(member.ws.send_json(data), timeout=3)
            except (TimeoutError, WebSocketDisconnect, OSError, RuntimeError):
                del self.members[seat]
                with suppress(TimeoutError, WebSocketDisconnect, OSError, RuntimeError):
                    await asyncio.wait_for(member.ws.close(1011), timeout=1)
        await asyncio.gather(*(deliver(seat, m) for seat, m in self.members.items()))

    def reset_models(self):
        for task in self.jobs.values():
            if task is not asyncio.current_task():
                task.cancel()
        self.jobs.clear()
        self.pending.clear()
        self.history.clear()

    async def presence(self):
        self.reset_models()
        while self.members:
            self.pair += 1
            roster = []
            for seat, m in self.members.items():
                m.invitations.clear()
                m.expired_through = 0
                roster.append(dict(id=seat, name=m.name, pet=m.pet, ai=m.ai, serverAI=m.server_ai))
            event = dict(type="room", pair=self.pair, members=roster, capacity=self.capacity)
            if self.invite_id:
                event["access"] = self.access()
            await self.broadcast(event)
            if len(self.members) == len(roster):
                break

    async def emit(self, seat: int, msg: Payload):
        self.sequence += 1
        if any(m.server_ai for m in self.members.values()):
            m = self.members[seat]
            speaker = m.pet + "（班迪）" if isinstance(msg, Reply) else m.name
            if isinstance(msg, Sticker):
                text = f"[表情 {msg.sticker}]"
            elif isinstance(msg, Action):
                text = f"[动作 {msg.action}]"
            else:
                text = msg.text
            self.history.append(json.dumps({"发言人": speaker, "内容": text}, ensure_ascii=False))
            while len(self.history) > 1 and sum(map(len, self.history)) > 6000:
                self.history.popleft()
        before = len(self.members)
        await self.broadcast(dict(msg.model_dump(exclude_none=True), id=self.sequence, sender=seat))
        if len(self.members) != before:
            await self.presence()

    async def model_status(self, seat: int, status: str):
        before = len(self.members)
        await self.broadcast(dict(type="model", pair=self.pair, sender=seat, status=status))
        if len(self.members) != before:
            await self.presence()

    async def answer(self, seat: int, pair: int):
        # Snapshot under the room lock, then release it during model I/O. Each
        # pet has at most one worker and one replaceable queued invitation.
        while True:
            async with self.lock:
                if self.pair != pair or seat not in self.pending:
                    return
                reply_to, history = self.pending.pop(seat)
                member = self.members[seat]
                now = monotonic()
                if len(self.calls) == self.calls.maxlen and now - self.calls[0] < 60:
                    del self.jobs[seat]
                    await self.model_status(seat, "limited")
                    return
                self.calls.append(now)
                await self.model_status(seat, "thinking")
                if self.pair != pair or seat not in self.jobs:
                    return
            try:
                action, text = await self.model.answer(member.pet, member.name, member.voice, history)
                result = Reply(type="ai", pair=pair, replyTo=reply_to, text=text, action=action)
            except (httpx.HTTPError, TimeoutError, ValueError, TypeError, LookupError, AttributeError):
                result = None
            async with self.lock:
                if self.pair != pair or seat not in self.jobs:
                    return
                if result:
                    await self.emit(seat, result)
                if self.pair != pair or seat not in self.jobs:
                    return
                if seat not in self.pending:
                    del self.jobs[seat]
                    await self.model_status(seat, "idle" if result else "failed")
                    return

    async def rotate(self, seat: int, ws: WebSocket, msg: Rotate):
        # Called under the room lock. No awaits between lookup and replacement
        # of the public code in the single-worker registry.
        rooms = ws.app.state.rooms
        if not self.invite_id or seat != next(iter(self.members)):
            await ws.send_json(dict(type="code-error", pair=self.pair, reason="owner"))
            return
        if msg.pair != self.pair:
            await ws.send_json(dict(type="code-error", pair=self.pair, reason="stale"))
            return
        code = msg.code or fresh_code(rooms)
        if code in rooms:
            await ws.send_json(dict(type="code-error", pair=self.pair, reason="taken"))
            return
        del rooms[self.code]
        self.code = code
        self.invite_id = secrets.token_urlsafe(12)
        rooms[code] = self
        before = len(self.members)
        await self.broadcast(dict(type="access", pair=self.pair, access=self.access()))
        if len(self.members) != before:
            await self.presence()

    async def publish(self, seat: int, ws: WebSocket, msg: Payload | Rotate):
        async with self.lock:
            member = self.members.get(seat)
            if not member or member.ws is not ws:
                raise Reject(4403)
            if isinstance(msg, Rotate):
                await self.rotate(seat, ws, msg)
                return
            # Never forward in-flight messages to a different roster.
            if msg.pair != self.pair or len(self.members) < 2:
                return
            if isinstance(msg, Chat) and msg.target is not None:
                target = self.members.get(msg.target)
                if not msg.ask or not target or not target.ai:
                    raise Reject(4400)
            if isinstance(msg, Reply):
                # A slow local model can finish after its invitation was evicted.
                if msg.replyTo <= member.expired_through:
                    return
                if msg.replyTo not in member.invitations:
                    raise Reject(4400)
                member.invitations.remove(msg.replyTo)
            await self.emit(seat, msg)
            if isinstance(msg, Chat) and msg.ask and msg.pair == self.pair and len(self.members) >= 2:
                for owner, m in self.members.items():
                    if msg.target is not None and msg.target != owner:
                        continue
                    if m.server_ai:
                        self.pending[owner] = self.sequence, list(self.history)
                        if owner not in self.jobs:
                            self.jobs[owner] = asyncio.create_task(self.answer(owner, self.pair))
                    elif m.ai:
                        m.invite(self.sequence)


class Reject(Exception):
    def __init__(self, code: int):
        self.code = code


@asynccontextmanager
async def lifespan(app: FastAPI):
    env = {**dotenv_values(Path(__file__).with_name(".env"), interpolate=False), **os.environ}
    configured = (env.get("DESKBANDIT_ROOM_CODES") or "").strip()
    codes = {code.strip() for code in configured.split(",")} if configured else set()
    if not all(re.fullmatch(FIXED_CODE, code) for code in codes):
        raise RuntimeError("Set DESKBANDIT_ROOM_CODES to comma-separated 16–128 character room codes (A-Z, a-z, 0-9, _, -).")
    size = (env.get("DESKBANDIT_MAX_USERS") or "10").strip()
    if not re.fullmatch(r"[0-9]{1,2}", size) or not 2 <= int(size) <= 32:
        raise RuntimeError("DESKBANDIT_MAX_USERS must be an integer from 2 to 32.")
    limit = (env.get("DESKBANDIT_MAX_ROOMS") or "100").strip()
    if not re.fullmatch(r"[0-9]{1,4}", limit) or int(limit) > 1000:
        raise RuntimeError("DESKBANDIT_MAX_ROOMS must be an integer from 0 to 1000.")
    if not codes and not int(limit):
        raise RuntimeError("Enable dynamic rooms or provide DESKBANDIT_ROOM_CODES.")
    async with httpx.AsyncClient(timeout=45, follow_redirects=False) as client:
        model = RoomModel.from_env(client, env)
        app.state.capacity = int(size)
        app.state.rooms = {code: Room(model, app.state.capacity, code) for code in codes}
        app.state.room_limit = len(codes) + int(limit)
        # A public create operation must not make an existing private model public.
        app.state.dynamic_model = model if int(limit) and env.get("DESKBANDIT_DYNAMIC_LLM") == "1" else None
        app.state.server_ai = (bool(codes) and model is not None) or app.state.dynamic_model is not None
        try:
            yield
        finally:
            tasks = [task for room in app.state.rooms.values() for task in room.jobs.values()]
            for room in app.state.rooms.values():
                room.reset_models()
            await asyncio.gather(*tasks, return_exceptions=True)
            app.state.rooms.clear()


with Path(__file__).with_name("pyproject.toml").open("rb") as manifest:
    version = tomllib.load(manifest)["project"]["version"]

app = FastAPI(version=version, lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/invite", response_class=HTMLResponse)
async def invitation():
    # Browser handles the URL fragment locally. This route needs no room access.
    nonce = secrets.token_urlsafe(18)
    return HTMLResponse(INVITE_PAGE.replace("{{nonce}}", nonce), headers={
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Security-Policy": (
            f"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; "
            "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        ),
    })


@app.get("/capabilities")
async def capabilities(request: Request):
    state = request.app.state
    return {"capacity": state.capacity, "serverAI": state.server_ai, "dynamicAI": state.dynamic_model is not None}


async def receive(ws: WebSocket) -> str:
    message = await ws.receive()
    if message["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(message["code"])
    text = message.get("text")
    if not text:
        raise Reject(4400)
    if len(text.encode()) > 8192:
        raise Reject(1009)
    return text


@app.websocket("/ws")
async def connect(ws: WebSocket):
    await ws.accept()
    room = None
    seat = None
    try:
        hello = handshake.validate_json(await asyncio.wait_for(receive(ws), timeout=10))
        state = ws.app.state
        if isinstance(hello, Create):
            if len(state.rooms) >= state.room_limit:
                raise Reject(4412)
            code = hello.code or fresh_code(state.rooms)
            if code in state.rooms:
                raise Reject(4413)
            room = Room(state.dynamic_model, state.capacity, code, dynamic=True)
        else:
            room = state.rooms.get(hello.code)
            if room is None:
                raise Reject(4403)
        seat = await room.join(ws, hello)
        recent = deque(maxlen=20)
        while True:
            text = await receive(ws)
            now = monotonic()
            if len(recent) == recent.maxlen and now - recent[0] < 10:
                raise Reject(4429)
            recent.append(now)
            await room.publish(seat, ws, payload.validate_json(text))
    except WebSocketDisconnect:
        return
    except (ValidationError, Reject, TimeoutError) as error:
        code = error.code if isinstance(error, Reject) else 4408 if isinstance(error, TimeoutError) else 4400
        with suppress(WebSocketDisconnect, OSError, RuntimeError):
            await ws.close(code)
    finally:
        if room:
            await room.leave(seat, ws)
