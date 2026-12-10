const socket = io();
const $ = id => document.getElementById(id);
const audio = $("audio");
let roomCode = "", role = "receiver", hostToken = "", state = null, ytPlayer = null, ytReady = false;
let localSeeking = false, lastMasterPosition = 0, currentTrackKey = "", audioUnlocked = false;
const isHost = () => role === "host";
function toast(s){const el=$("toast");el.textContent=s;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)}
function fmt(n){n=Math.max(0,Math.floor(Number(n)||0));return `${Math.floor(n/60)}:${String(n%60).padStart(2,"0")}`}
function ytId(url){try{const u=new URL(url);if(u.hostname.includes("youtu.be"))return u.pathname.slice(1);return u.searchParams.get("v")||u.pathname.split("/").filter(Boolean).pop()}catch{return ""}}
function setConnection(s){$("connection").textContent=s}
function showRoom(code, newRole){roomCode=code;role=newRole;$("entry").hidden=true;$("room").hidden=false;$("enableAudioBtn").hidden=isHost();$("roomLabel").textContent=code;$("roleLabel").textContent=role==="host"?"Original host":"Receiver";$("hostTools").hidden=!isHost();$("hostStatus").textContent=isHost()?"You are the original host":"Connected";$("playBtn").disabled=!isHost();$("pauseBtn").disabled=!isHost();$("stopBtn").disabled=!isHost();$("alignBtn").disabled=isHost();setConnection("Connected")}
$("createBtn").onclick=()=>socket.emit("create-room",{name:$("name").value});
$("joinBtn").onclick=()=>{const code=$("roomCode").value.trim().toUpperCase();const saved=localStorage.getItem("sync-host-"+code)||"";socket.emit("join-room",{roomCode:code,name:$("name").value,hostToken:saved})};
socket.on("room-created",d=>{hostToken=d.hostToken;localStorage.setItem("sync-host-"+d.roomCode,hostToken);showRoom(d.roomCode,"host");applyState(d.state);(d.messages||[]).forEach(renderMessage);toast("Room created. Share the code with your friends.")});
socket.on("room-joined",d=>{showRoom(d.state.roomCode,d.role);applyState(d.state);(d.messages||[]).forEach(renderMessage);toast("Joined room")});
socket.on("connect",()=>setConnection("Connected"));
socket.on("disconnect",()=>{setConnection("Disconnected");$("hostStatus").textContent="Connection lost"});
socket.on("error-message",toast);
socket.on("room-state",applyState);
socket.on("host-offline",()=>{audio.pause();if(ytPlayer&&ytReady)ytPlayer.pauseVideo();$("hostStatus").textContent="Original host offline — playback paused";toast("Host disconnected. Room playback paused.")});
function applyState(s){state=s;if(!s)return;$("hostStatus").textContent=s.hostOnline?(isHost()?"You are the original host":"Original host online"):"Original host offline — waiting for reconnect";$("trackTitle").textContent=s.track?.title||"No song selected";$("trackSubtitle").textContent=s.track?(s.track.type==="youtube"?"YouTube source":"Audio source"):"Waiting for the original host to load a song";lastMasterPosition=s.position||0;renderRequests(s.requests||[]);if(s.track){const key=s.track.type+"|"+s.track.url;if(key!==currentTrackKey){loadTrack(s.track);currentTrackKey=key}}}
function loadTrack(track){audio.pause();if(ytPlayer&&ytReady){try{ytPlayer.stopVideo()}catch{}}$("youtube").hidden=track.type!=="youtube";audio.hidden=track.type==="youtube";if(track.type==="youtube"){const id=ytId(track.url);if(!id){toast("Could not read YouTube video ID");return}if(ytReady){ytPlayer.loadVideoById(id);ytPlayer.pauseVideo()}else window.pendingVideoId=id}else{audio.src=track.url;audio.load()}localSeeking=false;updateTimeline(0,0)}
function updateTimeline(pos,dur){$("currentTime").textContent=fmt(pos);$("duration").textContent=fmt(dur);$("seek").value=dur?Math.round(pos/dur*1000):0}
audio.addEventListener("loadedmetadata",()=>{if(state){audio.currentTime=Math.min(state.position||0,audio.duration||0);updateTimeline(audio.currentTime,audio.duration)}});
audio.addEventListener("timeupdate",()=>{updateTimeline(audio.currentTime,audio.duration)});
audio.addEventListener("ended",()=>{if(isHost())socket.emit("set-playback",{action:"stop",position:0})});
$("seek").addEventListener("input",()=>{localSeeking=true;const dur=activeDuration();const p=dur*Number($("seek").value)/1000;updateTimeline(p,dur)});
$("seek").addEventListener("change",()=>{const dur=activeDuration();const p=dur*Number($("seek").value)/1000;if(isHost()){setLocalPosition(p);socket.emit("host-seek",{position:p})}else{setLocalPosition(p);toast("Seeking locally. Other listeners are unchanged.")}localSeeking=false});
function activeDuration(){if(state?.track?.type==="youtube"&&ytPlayer&&ytReady)return ytPlayer.getDuration()||0;return audio.duration||0}
function activePosition(){if(state?.track?.type==="youtube"&&ytPlayer&&ytReady)return ytPlayer.getCurrentTime()||0;return audio.currentTime||0}
function setLocalPosition(p){if(state?.track?.type==="youtube"&&ytPlayer&&ytReady)ytPlayer.seekTo(p,true);else if(audio.src)audio.currentTime=p;updateTimeline(p,activeDuration())}
function localPlay(){
  if(!audioUnlocked && !isHost()){toast("Click Enable Audio once to allow playback in this browser.");return}
  if(state?.track?.type==="youtube"){if(ytPlayer&&ytReady)ytPlayer.playVideo()}
  else if(audio.src)audio.play().catch(()=>toast("Audio is still blocked. Click Enable Audio and allow sound for this site."));
}
function localPause(){audio.pause();if(ytPlayer&&ytReady)ytPlayer.pauseVideo()}
function applyMasterTransport(action,position){if(!state?.track)return;if(action==="stop"){localPause();setLocalPosition(0);return}if(action==="pause"){localPause();return}if(action==="play"){if(isHost()&&!localSeeking){const current=activePosition();if(Math.abs(current-position)>2)setLocalPosition(position)}localPlay()}}
socket.on("host-seeked",d=>{lastMasterPosition=d.position;if(isHost())setLocalPosition(d.position)});
socket.on("track-changed",d=>{state.track=d.track;state.position=0;state.playing=false;loadTrack(d.track);currentTrackKey=d.track.type+"|"+d.track.url});
socket.on("master-transport",d=>applyMasterTransport(d.action,d.position));
$("enableAudioBtn").onclick=async()=>{
  try {
    audioUnlocked=true;
    if(state?.track?.type==="youtube"){
      if(!ytReady){toast("YouTube player is still loading. Click Enable Audio again in a moment.");return}
      if(state.playing){setLocalPosition(state.position||0);ytPlayer.playVideo()}
      else{ytPlayer.mute();ytPlayer.playVideo();setTimeout(()=>{ytPlayer.pauseVideo();ytPlayer.unMute()},300)}
    }else if(audio.src){
      if(state?.playing){setLocalPosition(state.position||0);await audio.play()}
      else{const oldMuted=audio.muted;audio.muted=true;await audio.play();audio.pause();audio.currentTime=state?.position||0;audio.muted=oldMuted}
    }
    $("enableAudioBtn").textContent="Audio Enabled ✓";$("enableAudioBtn").disabled=true;toast("Audio enabled. Synchronized playback can now start.")
  }catch(e){audioUnlocked=false;toast("Browser still blocked audio. Check Chrome site sound settings and click Enable Audio again.")}
};
$("playBtn").onclick=()=>{const p=activePosition();socket.emit("set-playback",{action:"play",position:p});localPlay()};
$("pauseBtn").onclick=()=>{const p=activePosition();socket.emit("set-playback",{action:"pause",position:p});localPause()};
$("stopBtn").onclick=()=>socket.emit("set-playback",{action:"stop",position:0});
$("alignBtn").onclick=()=>{if(!state?.track)return;setLocalPosition(state.position||0);if(state.playing)localPlay();else localPause();toast("Aligned with the host.")};
$("loadSong").onclick=()=>socket.emit("change-track",{title:$("songTitle").value,url:$("songUrl").value,type:$("songType").value});
$("chatForm").onsubmit=e=>{e.preventDefault();socket.emit("chat-message",$("chatInput").value);$("chatInput").value=""};
socket.on("chat-message",renderMessage);
function renderMessage(m){const box=$("messages");const el=document.createElement("div");el.className="msg";const b=document.createElement("b");b.textContent=m.from;const p=document.createElement("p");p.textContent=m.text;const t=document.createElement("time");t.textContent=new Date(m.time).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});el.append(b,p,t);box.append(el);box.scrollTop=box.scrollHeight}
$("requestForm").onsubmit=e=>{e.preventDefault();socket.emit("request-song",{title:$("requestTitle").value,url:$("requestUrl").value});$("requestTitle").value="";$("requestUrl").value="";toast("Song request sent to the original host.")};
socket.on("requests-updated",renderRequests);
function renderRequests(list){const box=$("requestList");box.innerHTML="";if(!list.length){box.innerHTML='<p class="hint">No pending requests.</p>';return}list.forEach(r=>{const el=document.createElement("div");el.className="request";const b=document.createElement("b");b.textContent=r.title;const small=document.createElement("small");small.textContent=`Requested by ${r.from} · ${r.url}`;el.append(b,small);if(isHost()){const actions=document.createElement("div");actions.className="request-actions";const yes=document.createElement("button");yes.textContent="Approve";yes.onclick=()=>socket.emit("decide-request",{id:r.id,accept:true});const no=document.createElement("button");no.textContent="Reject";no.className="secondary";no.onclick=()=>socket.emit("decide-request",{id:r.id,accept:false});actions.append(yes,no);el.append(actions)}box.append(el)})}
socket.on("approved-request",r=>{if(!isHost())return;$("songTitle").value=r.title;$("songUrl").value=r.url;$("songType").value=/(youtube\.com|youtu\.be)/i.test(r.url)?"youtube":"audio";toast("Request approved. Review and load it for the room.")});
window.onYouTubeIframeAPIReady=()=>{ytPlayer=new YT.Player("youtube",{height:"100%",width:"100%",videoId:window.pendingVideoId||"",playerVars:{playsinline:1,rel:0},events:{onReady:()=>{ytReady=true;if(window.pendingVideoId){ytPlayer.cueVideoById(window.pendingVideoId);window.pendingVideoId=""}},onStateChange:e=>{if(e.data===YT.PlayerState.ENDED&&isHost())socket.emit("set-playback",{action:"stop",position:0})}}})};
setInterval(()=>{if(!state?.track)return;const p=activePosition(),d=activeDuration();if(d)updateTimeline(p,d)},500);
