import { createHash } from 'node:crypto'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { roomLine, type RoomAccess, type RoomEntry, type RoomPage, type RoomSummary, type Roster,
  type SavedRoomLine } from '../shared/room.mts'
import { InputError } from './agent/input-error.mts'

// endpoint has already been normalized by joinFrame. Never persist a fixed code
// or an invitation URL. Older servers only identify the current invitation.
export function roomScope(endpoint: string, code: string, access?: RoomAccess) {
  const identity = access ? (access.roomId ? ['room', access.roomId] : ['invite', access.inviteId]) : ['fixed', code]
  const key = createHash('sha256').update(JSON.stringify([endpoint, ...identity])).digest('hex')
  return { key, server: new URL(endpoint).host, dynamic: !!access }
}

type Scope = ReturnType<typeof roomScope>

function readLine(row: Record<string, SQLOutputValue>): SavedRoomLine {
  return { ...JSON.parse(String(row.line)), localId: Number(row.id), time: Number(row.received_at) }
}

function checkKey(key: string) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw new InputError('无效的本机房间记录。')
}

export class RoomHistory {
  private db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
    db.exec(`
      CREATE TABLE IF NOT EXISTS room_messages (
        id INTEGER PRIMARY KEY, room_key TEXT NOT NULL, server TEXT NOT NULL,
        dynamic INTEGER NOT NULL, received_at INTEGER NOT NULL, line TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS room_history ON room_messages(room_key, id);
    `)
  }

  append(scope: Scope, entry: RoomEntry, roster: Roster) {
    this.db.prepare(`
      INSERT INTO room_messages (room_key, server, dynamic, received_at, line)
      VALUES (?, ?, ?, ?, ?)
    `).run(scope.key, scope.server, Number(scope.dynamic), Date.now(), JSON.stringify(roomLine(entry, roster)))
  }

  // A legacy server can only tell us about rotations witnessed while connected.
  rotate(previous: Scope, next: Scope) {
    if (previous.key !== next.key) {
      this.db.prepare('UPDATE room_messages SET room_key = ? WHERE room_key = ?').run(next.key, previous.key)
    }
  }

  list(): RoomSummary[] {
    return this.db.prepare(`
      SELECT m.*, rooms.first_id, rooms.total FROM room_messages m JOIN (
        SELECT MIN(id) AS first_id, MAX(id) AS latest, COUNT(*) AS total FROM room_messages GROUP BY room_key
      ) rooms ON m.id = rooms.latest ORDER BY m.id DESC
    `).all().map(row => ({
      key: String(row.room_key), number: Number(row.first_id), server: String(row.server), dynamic: !!row.dynamic,
      count: Number(row.total), latest: readLine(row)
    }))
  }

  page(key: string, before = Number.MAX_SAFE_INTEGER): RoomPage {
    checkKey(key)
    if (!Number.isSafeInteger(before) || before < 1) throw new InputError('无效的记录位置。')
    // Local IDs keep their order even when a relay restarts and reuses wire IDs.
    const rows = this.db.prepare(`
      SELECT id, received_at, line FROM room_messages
      WHERE room_key = ? AND id < ? ORDER BY id DESC LIMIT 101
    `).all(key, before)
    return { entries: rows.slice(0, 100).reverse().map(readLine), more: rows.length > 100 }
  }

  clear(key: string) {
    checkKey(key)
    this.db.prepare('DELETE FROM room_messages WHERE room_key = ?').run(key)
  }
}
