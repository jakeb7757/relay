import {LocalIndex} from './search-core';

const index = new LocalIndex();

self.onmessage = ({data}) => {
  if (data.type === 'replace') {
    index.replace(data.room, data.entries);
    if (data.statsRoom !== undefined) {
      self.postMessage({type: 'stats', stats: index.stats(data.statsRoom)});
    }
  }
  if (data.type === 'clear') {
    index.clear();
  }
  if (data.type === 'search') {
    const room = data.room === '*' ? null : data.room;
    self.postMessage({
      type: 'search',
      sequence: data.sequence,
      entries: index.search(room, data.query),
      stats: index.stats(room),
    });
  }
};
