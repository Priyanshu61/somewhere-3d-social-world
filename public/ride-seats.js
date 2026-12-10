export function createRideSeats({client,validCar,canBoard,onChange,onReject}) {
  let occupants = [];
  let revision = 0;
  let pending = null;
  let pendingTimer;
  const own = ()=>client.user?.id || 'local';
  const isHost = ()=>client.room?.hostId===own();
  const mySeat = ()=>occupants.find(seat=>seat.user===own());
  const find = (car,role)=>occupants.find(seat=>seat.car===car && seat.role===role);
  const send = message=>client.send(message).catch(()=>false);

  function clearPending() {
    clearTimeout(pendingTimer);
    pending=null;
  }
  function install(next) {
    occupants=next;
    const assigned=mySeat();
    if ((pending?.action==='join' && assigned) || (pending?.action==='leave' && !assigned)) clearPending();
    onChange();
  }
  function publish() {
    revision=Math.max(revision+1,Date.now());
    send({type:'vehicle-seats',revision,occupants});
  }
  function claim(user,car,role,point) {
    if (!validCar(car) || !['driver','passenger'].includes(role) ||
        occupants.some(seat=>seat.user===user) || find(car,role) ||
        (role==='passenger' && !find(car,'driver')) || !canBoard(car,role,point)) return false;
    install([...occupants,{car,role,user}]);
    if (client.connected) publish();
    return true;
  }
  function release(user) {
    const seat=occupants.find(item=>item.user===user);
    if (seat) install(occupants.filter(item=>item!==seat && !(seat.role==='driver' && item.car===seat.car)));
    if (client.connected) publish();
  }
  function reset() {
    clearPending();
    occupants=[];
    revision=0;
  }
  function request(action,details) {
    const intent=crypto.randomUUID();
    pending={action,intent};
    const timeout=()=>{
      if (pending?.intent!==intent) return;
      clearPending();
      onReject('Couldn’t reach your room host. Try again.');
    };
    pendingTimer=setTimeout(timeout,4500);
    send({type:'vehicle-request',action,intent,...details}).then(sent=>{if (!sent) timeout()});
  }

  window.addEventListener('room-data',({detail:{from,data}})=>{
    if (!client.connected || !client.room.members.some(member=>member.id===from && member.state==='approved')) return;
    if (data?.type==='hello' && isHost()) {
      publish();
    } else if (data?.type==='vehicle-request' && isHost()) {
      if (data.action==='leave') return release(from);
      const point={x:data.x,z:data.z};
      if (data.action==='join' && !claim(from,data.car,data.role,point)) {
        send({type:'vehicle-denied',to:from,intent:typeof data.intent==='string' ? data.intent.slice(0,36) : undefined});
      }
    } else if (from===client.room.hostId && data?.type==='vehicle-denied' && data.to===own() &&
        pending?.action==='join' && (!data.intent || data.intent===pending.intent)) {
      clearPending();
      onReject('That seat is unavailable. Move closer and try again.');
    } else if (from===client.room.hostId && data?.type==='vehicle-seats' &&
        Number.isSafeInteger(data.revision) && data.revision>revision && Array.isArray(data.occupants) &&
        data.occupants.length<=client.room.members.length) {
      const valid = data.occupants.every(seat=>seat && validCar(seat.car) &&
        ['driver','passenger'].includes(seat.role) &&
        client.room.members.some(member=>member.id===seat.user && member.state==='approved'));
      if (!valid) return;
      revision=data.revision;
      install(data.occupants);
    }
  });
  window.addEventListener('room-roster',({detail:{members}})=>{
    const online=new Set(members.filter(member=>member.online).map(member=>member.id));
    if (!isHost()) {
      const inactive=new Set(occupants.filter(seat=>seat.role==='driver' && !online.has(seat.user)).map(seat=>seat.car));
      if (inactive.size) install(occupants.filter(seat=>!inactive.has(seat.car)));
      return;
    }
    for (const {user} of [...occupants]) if (user!==own() && !online.has(user)) release(user);
  });
  return {
    mySeat,find,reset,
    get pending(){return pending?.action || null;},
    join(car,role,point) {
      if (pending) return;
      if (!client.connected || isHost()) {
        if (!claim(own(),car,role,point)) onReject('That seat is unavailable.');
        return;
      }
      request('join',{car,role,x:point.x,z:point.z});
    },
    leave() {
      if (pending) return;
      if (!client.connected || isHost()) release(own());
      else request('leave');
    }
  };
}
