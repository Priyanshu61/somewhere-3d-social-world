const directoryName = 'somewhere-buffered-movies';
const filePattern = /^movie-[0-9a-f-]{36}$/;
const lockName = name => directoryName+'/'+name;

export function canStoreFullMovie() {
  return typeof navigator.storage?.getDirectory==='function' &&
    typeof globalThis.FileSystemFileHandle?.prototype.createWritable==='function';
}

export async function removeAbandonedMovies() {
  if (!canStoreFullMovie() || !navigator.locks) return;
  try {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle(directoryName);
    for await (const [name,handle] of directory.entries()) {
      if (handle.kind!=='file' || !filePattern.test(name)) continue;
      await navigator.locks.request(lockName(name),{ifAvailable:true},async lock=>{
        if (lock) await directory.removeEntry(name).catch(()=>{});
      });
    }
  } catch {
    // There is nothing to clean up on a first visit.
  }
}

async function keepFileInUse(name) {
  if (!navigator.locks) return ()=>{};
  let release;
  const held = new Promise(resolve=>{ release = resolve; });
  await new Promise((acquired,reject)=>{
    navigator.locks.request(lockName(name),async()=>{
      acquired();
      await held;
    }).catch(reject);
  });
  return release;
}

export async function openMovieDestination(offer) {
  if (!canStoreFullMovie()) throw Error('This browser can’t store a full movie. Try Chrome or Edge.');
  await removeAbandonedMovies();
  const {quota,usage} = await navigator.storage.estimate().catch(()=>({}));
  if (Number.isFinite(quota) && Number.isFinite(usage) && quota-usage<offer.size) {
    throw Error('There isn’t enough browser storage for this movie. Free up disk space and try again.');
  }

  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(directoryName,{create:true});
  const name = 'movie-'+crypto.randomUUID();
  const release = await keepFileInUse(name);
  let handle, writer;
  try {
    handle = await directory.getFileHandle(name,{create:true});
    writer = await handle.createWritable();
  } catch (error) {
    await directory.removeEntry(name).catch(()=>{});
    release();
    throw error;
  }

  let closing, cleanup;
  return {
    write: bytes=>writer.write(bytes),
    async finish() {
      closing = writer.close();
      await closing;
      return handle.getFile();
    },
    abort() {
      if (!cleanup) cleanup = (async()=>{
        try {
          await (closing || writer.abort()).catch(()=>{});
          await directory.removeEntry(name).catch(()=>{});
        } finally {
          release();
        }
      })();
      return cleanup;
    }
  };
}
