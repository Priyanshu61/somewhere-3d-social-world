// The host gives the movie key to approved viewers over the encrypted room channel.
// Only the block number is used for routing. Bind the ciphertext to the exact movie.
export const blockBytes = 256 * 1024;
const overhead = 4 + 12 + 16; // block index, random IV, GCM tag

export async function movieCipher(secret,room,movie) {
  if (!/^[\w-]{43}$/.test(secret)) throw Error('Invalid movie key.');
  const raw=Uint8Array.from(atob(secret.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
  const encode=new TextEncoder();
  const params=(index,iv)=>({
    name:'AES-GCM',iv,additionalData:encode.encode(JSON.stringify([room,movie.id,movie.size,index]))
  });
  function length(index) {
    const remaining=movie.size-index*blockBytes;
    if (!Number.isSafeInteger(index) || index<0 || remaining<=0) throw Error('Invalid movie block.');
    return Math.min(remaining,blockBytes);
  }
  return {
    async seal(index,bytes) {
      if (bytes.byteLength!==length(index)) throw Error('Incomplete movie block.');
      const packet=new Uint8Array(overhead+bytes.byteLength);
      new DataView(packet.buffer).setUint32(0,index);
      const iv=crypto.getRandomValues(packet.subarray(4,16));
      const encrypted=await crypto.subtle.encrypt(params(index,iv),key,bytes);
      packet.set(new Uint8Array(encrypted),16);
      return packet.buffer;
    },
    async open(packet) {
      const index=new DataView(packet).getUint32(0);
      if (packet.byteLength!==overhead+length(index)) throw Error('Invalid movie packet.');
      const clear=await crypto.subtle.decrypt(params(index,new Uint8Array(packet,4,12)),key,new Uint8Array(packet,16));
      return new Uint8Array(clear);
    }
  };
}
