export interface SearchEntry {id:string;room:string;body:string;timestamp:number;}
/** In-memory only. The owning tab rebuilds this from authorized decrypted timelines. */
export class LocalIndex {
  private entries=new Map<string,SearchEntry>();
  replace(room:string,entries:SearchEntry[]) {
    for(const [id,entry] of this.entries) if(entry.room===room) this.entries.delete(id);
    for(const entry of entries) if(entry.room===room) this.entries.set(entry.id,entry);
  }
  search(room:string,query:string) {const q=query.trim().toLocaleLowerCase();return [...this.entries.values()].filter(e=>e.room===room && q && e.body.toLocaleLowerCase().includes(q)).sort((a,b)=>a.timestamp-b.timestamp);}
  clear(){this.entries.clear();}
}
