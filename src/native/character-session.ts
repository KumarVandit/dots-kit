/** A retained iframe can outlive several characters and renderer handoffs. */
export class CharacterSession {
  id = crypto.randomUUID();
  private state?: Uint8Array;
  private activities?: boolean;

  enter(state: Uint8Array, activities: boolean) {
    if (state === this.state && activities === this.activities) return false;
    this.state = state;
    this.activities = activities;
    this.id = crypto.randomUUID();
    return true;
  }

  accepts(message: { ownerId?: string; presentation?: string }) {
    return message.ownerId === this.id && (!message.presentation || message.presentation === (this.activities ? 'avatar' : 'editor'));
  }
}
