import { actions, stickers, type RoomEvent, type Roster } from '../../shared/room.mts'
import { gestures, type Speech } from '../../shared/speech.mts'
import { excerpt } from './reply.mts'

// One instance per roster. Keep only invitation IDs and names, never chat text.
export class RoomSpeech {
  private roster: Roster
  private invitations = new Map<number, string>()

  constructor(roster: Roster) {
    this.roster = roster
  }

  receive(event: RoomEvent): Speech | undefined {
    if (event.type !== 'chat' && event.type !== 'sticker' && event.type !== 'action' && event.type !== 'ai') return
    const sender = this.roster.members.find(member => member.id === event.sender)
    if (!sender) return
    const mine = sender.id === this.roster.self
    if (event.type === 'chat') {
      if (event.ask && (event.target === undefined || event.target === this.roster.self)) {
        this.invitations.set(event.id, sender.name)
        if (this.invitations.size > 32) this.invitations.delete(this.invitations.keys().next().value!)
      }
      return
    }
    if (event.type === 'ai') {
      if (!mine) return
      const inviter = this.invitations.get(event.replyTo)
      this.invitations.delete(event.replyTo)
      const speech = excerpt([event])
      if (inviter) speech.source = '回应 ' + inviter
      return speech
    }
    const line = event.type === 'sticker'
      ? { action: stickers[event.sticker].action, text: stickers[event.sticker].label }
      : { action: event.action, text: actions[event.action] ?? gestures[event.action] }
    return { lines: [line], more: false, source: mine ? sender.name + '（我）' : '来自 ' + sender.name }
  }
}
