// The tab's name in the browser, while the page is in the background: a partner's challenge or offer is in the page's title ("Jeff wants to battle! · The Soul Link Tracker"), so that it
// shows on the tab strip of a player who is in another window. Put back as it was when the notice is gone or the page is seen again; a title that something else changed in the
// meantime is left alone.
export interface TitleDocument {
  title: string;
  hidden: boolean;
}

export class TitleAlert {
  private base = "";
  private applied: string | null = null;
  private text: string | null = null;

  constructor(private readonly doc: TitleDocument) {}

  /** The notice's first line, or null for none. */
  set(text: string | null) {
    this.text = text;
    this.update();
  }

  /** The page went to the front or the back. */
  seen() {
    this.update();
  }

  private update() {
    const wanted = this.text !== null && this.doc.hidden;
    if (!wanted) {
      if (this.applied !== null && this.doc.title === this.applied) this.doc.title = this.base;
      this.applied = null;
      return;
    }
    if (this.applied === null || this.doc.title !== this.applied) this.base = this.doc.title;
    this.applied = `${this.text} · ${this.base}`;
    this.doc.title = this.applied;
  }
}
