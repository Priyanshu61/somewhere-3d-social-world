const winningLines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const emptyBoard = () => Array(9).fill(null);
const newMatch = () => ({board:emptyBoard(),players:{X:null,O:null},turn:'X',revision:0});
const nextMark = mark => mark==='X'?'O':'X';

function outcome(board) {
  for (const [a,b,c] of winningLines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return {mark:board[a],line:[a,b,c]};
  }
  return board.every(Boolean) ? {mark:'draw',line:[]} : null;
}

function practiceMove(board) {
  for (const mark of ['O','X']) {
    const spot = board.findIndex((value,index)=>{
      if (value) return false;
      const candidate = board.slice();
      candidate[index] = mark;
      return outcome(candidate)?.mark === mark;
    });
    if (spot>=0) return spot;
  }
  return [4,0,8,2,6,1,3,5,7].find(index=>!board[index]);
}

export function initGameHouse({client,inHouse,showBoard,notify}) {
  const $ = selector => document.querySelector(selector);
  const boardElement = $('#houseBoard');
  const status = $('#houseStatus');
  const soloButton = $('#houseSolo');
  const roomButton = $('#houseRoom');
  const seatButton = $('#houseSeat');
  const restart = $('#houseRestart');
  const cells = [];
  let mode = 'solo', practice = emptyBoard(), thinking = false, match = newMatch();
  let gameSession = crypto.randomUUID(), hostSession = '', roomRevision = -1;

  for (let index=0;index<9;index++) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.onclick = () => playCell(index);
    cells.push(cell);
    boardElement.append(cell);
  }

  const myMark = () => ['X','O'].find(mark=>match.players[mark] && match.players[mark]===client.user?.id);
  const ready = () => !!match.players.X && !!match.players.O;
  const isHost = () => !!client.user && client.room?.hostId===client.user.id;
  const nameFor = id => client.room?.members.find(person=>person.id===id)?.name || 'Your friend';

  function render() {
    const solo = mode==='solo';
    const board = solo ? practice : match.board;
    const end = outcome(board);
    const mark = myMark();
    for (const [index,cell] of cells.entries()) {
      cell.textContent = board[index] || '';
      cell.classList.toggle('winning',end?.line.includes(index) || false);
      cell.dataset.mark = board[index] || '';
      cell.setAttribute('aria-label','Row '+(Math.floor(index/3)+1)+', column '+(index%3+1)+': '+(board[index] || 'empty'));
      cell.disabled = !!board[index] || !!end || (solo ? thinking : !ready() || mark!==match.turn);
    }
    soloButton.setAttribute('aria-pressed',String(solo));
    roomButton.setAttribute('aria-pressed',String(!solo));
    seatButton.hidden = solo;
    seatButton.disabled = !mark && ready();
    seatButton.textContent = mark ? 'Leave table' : ready() ? 'Table full' : 'Join table';
    restart.hidden = solo ? !practice.some(Boolean) : !mark || !end;
    if (end) {
      if (end.mark==='draw') status.textContent = 'Draw. Play another round?';
      else if (solo) status.textContent = end.mark==='X'?'You won!':'The house won this round.';
      else status.textContent = nameFor(match.players[end.mark])+' won as '+end.mark+'.';
    } else if (solo) status.textContent = thinking?'House turn…':'Your turn as X.';
    else if (!ready()) status.textContent = mark?'Waiting for another player to join.':'Join the table with a friend from your room.';
    else status.textContent = mark===match.turn?'Your turn as '+mark+'.':nameFor(match.players[match.turn])+'’s turn as '+match.turn+'.';
    showBoard(board);
  }

  function publish() {
    client.send({type:'house-state',session:gameSession,...match}).catch(()=>{});
  }

  function changeMatch(action,player) {
    const seat = ['X','O'].find(mark=>match.players[mark]===player);
    if (action.action==='join' && !seat && !ready()) {
      match.players[match.players.X?'O':'X'] = player;
    } else if (action.action==='leave' && seat) {
      match.players[seat] = null;
      match.board = emptyBoard();
      match.turn = 'X';
    } else if (action.action==='reset' && seat && outcome(match.board)) {
      match.board = emptyBoard();
      match.turn = 'X';
    } else if (action.action==='mark' && ready() && seat===match.turn &&
      action.revision===match.revision && !outcome(match.board) &&
      Number.isInteger(action.index) && action.index>=0 && action.index<9 && !match.board[action.index]) {
      match.board[action.index] = seat;
      match.turn = nextMark(match.turn);
    } else return;
    match.revision++;
    if (mode==='room') render();
    publish();
  }

  async function roomAction(action,index) {
    if (action!=='leave' && !inHouse()) return;
    if (!client.connected) return notify('Connect to your room to play with a friend.');
    const packet = {type:'house-action',action,index,revision:match.revision};
    if (isHost()) changeMatch(packet,client.user.id);
    else if (!await client.send(packet).catch(()=>false)) notify('Rejoin your room and try again.');
  }

  function playCell(index) {
    if (!inHouse() || cells[index].disabled) return;
    if (mode==='room') {
      roomAction('mark',index);
      return;
    }
    practice[index] = 'X';
    thinking = !outcome(practice);
    render();
    if (!thinking) return;
    const current = practice;
    setTimeout(()=>{
      if (practice!==current) return;
      current[practiceMove(current)] = 'O';
      thinking = false;
      if (mode==='solo') render();
    },380);
  }

  soloButton.onclick = ()=>{mode='solo';render();};
  roomButton.onclick = ()=>{mode='room';render();};
  seatButton.onclick = ()=>roomAction(myMark()?'leave':'join');
  restart.onclick = ()=>{
    if (!inHouse()) return;
    if (mode==='room') roomAction('reset');
    else {
      practice = emptyBoard();
      thinking = false;
      render();
    }
  };

  for (const event of ['room-ready','room-left']) window.addEventListener(event,()=>{
    mode = 'solo';
    practice = emptyBoard();
    thinking = false;
    match = newMatch();
    gameSession = crypto.randomUUID();
    hostSession = '';
    roomRevision = -1;
    render();
  });
  window.addEventListener('room-connected',()=>{if (isHost()) publish();});
  window.addEventListener('room-roster',event=>{
    if (!isHost()) {
      // Refresh the names in the status line whenever the roster changes.
      if (mode==='room') render();
      return;
    }
    const online = new Set(event.detail.members.filter(person=>person.online).map(person=>person.id));
    for (const mark of ['X','O']) {
      const id = match.players[mark];
      if (id && id!==client.user.id && !online.has(id)) changeMatch({action:'leave'},id);
    }
  });
  render();

  return {
    receive(data,id) {
      if (isHost()) {
        if (data.type==='hello') publish();
        if (data.type==='house-action') changeMatch(data,id);
        return;
      }
      if (data.type!=='house-state' || id!==client.room?.hostId || typeof data.session!=='string' || !Number.isSafeInteger(data.revision) ||
        (hostSession===data.session && data.revision<=roomRevision) || !Array.isArray(data.board) || data.board.length!==9 ||
        !data.board.every(mark=>mark===null || mark==='X' || mark==='O') ||
        !['X','O'].includes(data.turn) || !data.players) return;
      const approved = new Set(client.room.members.filter(person=>person.state==='approved').map(person=>person.id));
      const players = {X:data.players.X,O:data.players.O};
      if (!Object.values(players).every(person=>person===null || approved.has(person)) ||
        (players.X && players.X===players.O)) return;
      hostSession = data.session;
      roomRevision = data.revision;
      match = {board:data.board,players,turn:data.turn,revision:roomRevision};
      if (mode==='room') render();
    },
    render,
    exit(){if (myMark() && client.connected) roomAction('leave');}
  };
}
