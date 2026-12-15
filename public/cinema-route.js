// Warming a route exchanges the per-movie key and opens the socket, but never
// requests file data. Leaving the cinema also cancels an unfinished handshake.
export function warmRelay(connect) {
  const controller=new AbortController();
  let socket;
  const ready=connect(controller.signal).then(link=>{
    if (controller.signal.aborted) {
      link.close();
      return null;
    }
    return socket=link;
  },()=>null);
  return {
    ready,
    close() {
      if (controller.signal.aborted) return;
      controller.abort();
      socket?.close();
    }
  };
}

// Relay matching ranges once for the room. On a slow handshake or a gap in
// delivery, negotiate one direct path while the relay is still usable.
export async function openMovieRoute({relay,connectDirect,signal,slowMs,onRoute}) {
  let socket,peer,connecting,timer;
  let waiting=1, delivered=0, checked=false;
  function direct() {
    if (!connecting) {
      connecting=connectDirect(signal).catch(error=>{
        connecting=null;
        throw error;
      });
    }
    return connecting;
  }
  function useDirect(link) {
    if (signal.aborted) throw signal.reason;
    if (!peer) {
      peer=link;
      onRoute('Direct');
      clearTimeout(timer);
      relay?.close();
    }
    return peer;
  }
  function watch() {
    clearTimeout(timer);
    if (!relay || peer || checked || !waiting || signal.aborted) return;
    timer=setTimeout(async()=>{
      checked=true;
      const before=delivered;
      try {
        const link=await direct();
        // No duplicate uploads. Stay on a relay that recovered while WebRTC
        // was connecting, or switch without waiting for a failed read.
        if (peer || signal.aborted) return;
        if (socket && (!waiting || delivered-before>=3)) {
          link.close();
          connecting=null;
        } else useDirect(link);
      } catch {
        // Some networks block direct peers. Leave a working relay alone.
      }
    },slowMs);
  }

  signal.throwIfAborted();
  signal.addEventListener('abort',()=>{
    clearTimeout(timer);
    relay?.close();
  },{once:true});
  watch();
  if (relay) socket=await relay.ready;
  signal.throwIfAborted();
  waiting=0;
  clearTimeout(timer);
  if (!peer && socket) onRoute('Room relay');
  else if (!peer) useDirect(await direct());

  return async (start,end,cancel)=>{
    signal.throwIfAborted();
    cancel.throwIfAborted();
    if (socket && !peer) {
      if (++waiting===1) watch();
      try {
        const bytes=await socket.read(start,end,cancel);
        delivered++;
        return bytes;
      } catch (error) {
        if (signal.aborted || cancel.aborted) throw error;
        if (!peer) useDirect(await direct());
      } finally {
        waiting--;
        watch();
      }
    }
    // Reads interrupted by switching routes keep their original byte offsets.
    return peer.read(start,end,cancel);
  };
}
