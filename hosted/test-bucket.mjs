import {createHash} from 'node:crypto';
export function makeTestBucket() {
  const objects = new Map();
  return {
    async head(key) { return objects.get(key) ?? null; },
    async put(key,bytes,{onlyIf,httpMetadata,customMetadata}) {
      if (onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null;
      if (onlyIf?.etagMatches && objects.get(key)?.etag !== onlyIf.etagMatches) return null;
      const data = bytes.slice();
      const item = {key,data,size:data.length,uploaded:new Date(),httpMetadata,customMetadata,
        etag:createHash('md5').update(data).digest('hex')};
      objects.set(key,item);
      return item;
    },
    async get(key,{range,onlyIf}) {
      const item = objects.get(key);
      if (!item || (onlyIf?.etagMatches && item.etag !== onlyIf.etagMatches)) return null;
      const data = range ? item.data.slice(range.offset,range.offset+range.length) : item.data;
      return {...item,body:new Blob([data]).stream()};
    },
    async delete(key) { objects.delete(key); }
  };
}
