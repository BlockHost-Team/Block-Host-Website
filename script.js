// Front-end demo only. All data is fictional; no backend or real server connection.
const demoServers = [
  {name:"Survival SMP", meta:"Example software 1.0 · example.invalid · 6 / 20 players", status:"online", cpu:24, ram:"2.8 / 4.0 GB", ramPct:70, disk:"6.4 / 20 GB", diskPct:32},
  {name:"Friends World", meta:"Example software 1.0 · example.invalid · 0 / 10 players", status:"offline", cpu:0, ram:"0.0 / 4.0 GB", ramPct:0, disk:"1.2 / 20 GB", diskPct:6}
];
const homeView=document.getElementById("homeView"), panelView=document.getElementById("panelView");
const dropdown=document.getElementById("serversDropdown"), menuBtn=document.getElementById("myServersBtn");
let currentServer=0, toastTimer;
function notify(message){const t=document.getElementById("toast");t.textContent=message;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),2300)}
function showHome(){panelView.hidden=true;homeView.hidden=false;dropdown.hidden=true;menuBtn.setAttribute("aria-expanded","false");window.scrollTo({top:0,behavior:"smooth"})}
function showPanel(index){currentServer=index;const s=demoServers[index];homeView.hidden=true;panelView.hidden=false;dropdown.hidden=true;menuBtn.setAttribute("aria-expanded","false");document.getElementById("crumbName").textContent=s.name;document.getElementById("sidebarName").textContent=s.name;document.getElementById("panelName").textContent=s.name;document.getElementById("panelMeta").textContent=s.meta;document.getElementById("cpuText").textContent=s.cpu+"%";document.getElementById("cpuBar").style.width=s.cpu+"%";document.getElementById("ramText").textContent=s.ram;document.getElementById("ramBar").style.width=s.ramPct+"%";document.getElementById("diskText").textContent=s.disk;document.getElementById("diskBar").style.width=s.diskPct+"%";setStatus(s.status);document.getElementById("consoleLog").textContent=`[12:00:01 INFO]: Welcome to the ${s.name} demo panel.\\n[12:00:05 INFO]: Example console output only.\\n[12:01:12 INFO]: No real server connection is active.`;window.scrollTo({top:0,behavior:"smooth"})}
function setStatus(status){const badge=document.getElementById("statusBadge");badge.className="status large"+(status==="offline"?" offline":"");badge.innerHTML=`<i></i> ${status==="online"?"Online":status==="starting"?"Starting":"Offline"}`;document.getElementById("sideStatus").textContent="Demo status: "+status;document.getElementById("sideDot").className="dot "+(status==="offline"?"offline":"online")}
menuBtn.addEventListener("click",()=>{dropdown.hidden=!dropdown.hidden;menuBtn.setAttribute("aria-expanded",String(!dropdown.hidden))});
document.addEventListener("click",e=>{if(!e.target.closest(".menu-wrap")){dropdown.hidden=true;menuBtn.setAttribute("aria-expanded","false")}});
document.querySelectorAll("[data-server]").forEach(b=>b.addEventListener("click",()=>showPanel(Number(b.dataset.server))));
document.getElementById("backHomeBtn").addEventListener("click",showHome);
document.getElementById("brandHome").addEventListener("click",e=>{e.preventDefault();showHome()});
document.getElementById("homeLink").addEventListener("click",e=>{e.preventDefault();showHome()});
document.getElementById("heroServersBtn").addEventListener("click",()=>document.getElementById("serverOverview").scrollIntoView({behavior:"smooth"}));
document.getElementById("addServerBtn").addEventListener("click",()=>notify("Example only — server creation is not connected."));
document.getElementById("startBtn").addEventListener("click",()=>{setStatus("starting");notify("Demo preview: starting…");setTimeout(()=>setStatus("online"),850)});
document.getElementById("restartBtn").addEventListener("click",()=>{setStatus("starting");notify("Demo preview: restarting…");setTimeout(()=>setStatus("online"),1000)});
document.getElementById("stopBtn").addEventListener("click",()=>{setStatus("offline");notify("Demo preview: server stopped.")});
document.getElementById("consoleForm").addEventListener("submit",e=>{e.preventDefault();const input=document.getElementById("cmdInput");const command=input.value.trim();if(!command)return;const log=document.getElementById("consoleLog");log.textContent+=`\\n> ${command}\\n[DEMO] Command displayed only — not executed.`;log.scrollTop=log.scrollHeight;input.value=""});
