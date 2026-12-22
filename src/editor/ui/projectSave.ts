// Saving a project from one browser tab without undoing what another did:
// each tab keeps its own copy of the project it opened, so a save first
// looks at what is stored. When another tab has saved since, this tab's copy
// becomes a project of its own, and both are kept.
import { getProject, putProject, type StoredProject } from "../../storage/db";

export class ProjectSaver {
  /** When each project was stored, as this tab last read or wrote it. */
  private readonly seen = new Map<string, number>();
  /** The project a copy was made of, and the copy's id: later saves go to the copy. */
  private readonly moved = new Map<string, string>();

  constructor(private readonly newId: () => string) {}

  /** This tab shows the project as it was stored then. */
  opened(p: { id: string; updatedAt: number }): void {
    this.seen.set(p.id, p.updatedAt);
  }

  /**
   * Store a project; rejects when it could not be. Returns where it went: a
   * new id and name when another tab had changed it. `last`: the page is
   * closing, so there is no time to look first.
   */
  async save(p: Omit<StoredProject, "updatedAt">, last = false): Promise<{ id: string; name: string }> {
    let id = this.moved.get(p.id) ?? p.id;
    let name = p.name;
    if (!last) {
      const there = await getProject(id);
      if (there && there.updatedAt > (this.seen.get(id) ?? 0)) {
        id = this.newId();
        name = `${name} (2)`;
      }
    }
    // (never the same time twice: a later save is always the newer one)
    const updatedAt = Math.max(Date.now(), (this.seen.get(id) ?? 0) + 1);
    await putProject({ ...p, id, name, updatedAt });
    this.seen.set(id, updatedAt);
    if (id !== p.id) this.moved.set(p.id, id);
    return { id, name };
  }
}
