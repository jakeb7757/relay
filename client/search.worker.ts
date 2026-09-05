import {LocalIndex} from './search-core';
const index=new LocalIndex();
self.onmessage=({data})=>{
  if(data.type==='replace') index.replace(data.room,data.entries);
  if(data.type==='clear') index.clear();
  if(data.type==='search') self.postMessage({sequence:data.sequence,entries:index.search(data.room,data.query)});
};
