export interface SearchEntry {
  id: string;
  room: string;
  body: string;
  timestamp: number;
  sender?: string;
  threadId?: string;
}

export interface SearchStats {
  count: number;
  earliestTimestamp: number | null;
}

/** In-memory only. The owning tab rebuilds this from authorized decrypted timelines. */
export class LocalIndex {
  private entries = new Map<string, SearchEntry>();

  replace(room: string, entries: SearchEntry[]) {
    for (const [id, entry] of this.entries) if (entry.room === room) this.entries.delete(id);
    for (const entry of entries) if (entry.room === room) this.entries.set(entry.id, entry);
  }

  search(room: string | null, query: string): SearchEntry[] {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return [];
    const allRooms = room === null || room === '*';
    return [...this.entries.values()]
      .filter(e => (allRooms || e.room === room) && e.body.toLocaleLowerCase().includes(q))
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  stats(room: string | null): SearchStats {
    const allRooms = room === null || room === '*';
    let count = 0;
    let earliest: number | null = null;
    for (const entry of this.entries.values()) {
      if (!allRooms && entry.room !== room) continue;
      count++;
      if (earliest === null || entry.timestamp < earliest) earliest = entry.timestamp;
    }
    return {count, earliestTimestamp: earliest};
  }

  clear() {
    this.entries.clear();
  }
}
