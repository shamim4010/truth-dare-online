"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FiPlus, FiTrash2, FiRotateCw, FiUsers, FiWifiOff } from "react-icons/fi";
import { OFFLINE_TRUTHS, OFFLINE_DARES } from "@/lib/offlineCards";

const MODE_CATS = {
  classic: ["friendship","personal","creative","random"],
  friends: ["friendship","funny","personal"],
  party: ["funny","embarrassing","random","creative"],
  funny: ["funny","embarrassing"],
  couples: ["relationship","romantic","personal"],
  challenge: ["adventure","personal","embarrassing","creative"],
  random: Object.keys(OFFLINE_TRUTHS),
};
const MODES = Object.keys(MODE_CATS);
const pick = (arr) => arr[Math.floor(Math.random()*arr.length)];

export default function OfflinePage(){
  const [names,setNames]=useState([]);
  const [input,setInput]=useState("");
  const [mode,setMode]=useState("classic");
  const [lang,setLang]=useState("bn");
  const [started,setStarted]=useState(false);
  const [spinning,setSpinning]=useState(false);
  const [angle,setAngle]=useState(0);
  const [answerer,setAnswerer]=useState(null);
  const [dealer,setDealer]=useState(null);
  const [card,setCard]=useState(null);
  const [round,setRound]=useState(0);
  const timer=useRef(null);

  useEffect(()=>{ try{ const s=JSON.parse(localStorage.getItem("td:offline")||"null"); if(s){setNames(s.names||[]); setMode(s.mode||"classic"); setLang(s.lang||"bn");} }catch{} },[]);
  useEffect(()=>{ try{localStorage.setItem("td:offline",JSON.stringify({names,mode,lang}));}catch{} },[names,mode,lang]);
  useEffect(()=>()=>clearTimeout(timer.current),[]);

  const add=()=>{ const n=input.trim().slice(0,24); if(!n) return; if(names.some(x=>x.toLowerCase()===n.toLowerCase())){setInput("");return;} if(names.length>=12) return; setNames([...names,n]); setInput(""); };
  const spin=()=>{
    if(names.length<2||spinning) return;
    setStarted(true); setCard(null); setAnswerer(null); setDealer(null); setSpinning(true);
    const ai=Math.floor(Math.random()*names.length);
    let di=Math.floor(Math.random()*names.length); if(di===ai) di=(di+1)%names.length;
    const target=(360/names.length)*ai;
    setAngle(prev=>{ const base=Math.ceil(prev/360)*360; return base+360*5+target; });
    timer.current=setTimeout(()=>{ setAnswerer(ai); setDealer(di); setSpinning(false); setRound(r=>r+1); },3200);
  };
  const deal=(kind)=>{
    const cats=MODE_CATS[mode]||MODE_CATS.classic;
    const pool=kind==="truth"?OFFLINE_TRUTHS:OFFLINE_DARES;
    const cat=pick(cats.filter(c=>pool[c]?.length))||"random";
    const item=pick(pool[cat]);
    setCard({kind,cat,text:lang==="bn"?item[1]:item[0],alt:lang==="bn"?item[0]:item[1]});
  };
  const reshuffle=()=>{ if(answerer!==null) deal(card?.kind||"truth"); };

  return <div className="mx-auto max-w-3xl space-y-5">
    <div className="text-center">
      <p className="eyebrow"><FiWifiOff className="inline"/> Offline Mode</p>
      <h1 className="text-3xl font-extrabold">এক ফোনেই সবাই মিলে খেলো</h1>
      <p className="mt-2 text-muted">Login লাগবে না, internet লাগবে না, chat নেই। আশেপাশে যারা আছে তাদের নাম add করো, bottle spin করো।</p>
    </div>

    <section className="card p-5">
      <h2 className="font-bold flex items-center gap-2"><FiUsers/> Player names ({names.length}/12)</h2>
      <div className="mt-3 flex gap-2">
        <input className="input min-w-0 flex-1" value={input} maxLength={24} placeholder="নাম লিখো, যেমন Shamim"
          onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add();}} />
        <button className="btn-primary shrink-0" onClick={add}><FiPlus/> Add</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {names.map((n,i)=><span key={n} className="meta-pill !text-sm !py-1.5 !px-3 flex items-center gap-2">{n}
          <button aria-label={`Remove ${n}`} onClick={()=>setNames(names.filter((_,x)=>x!==i))}><FiTrash2 size={13}/></button></span>)}
        {names.length===0 && <p className="text-sm text-muted">কমপক্ষে ২ জনের নাম add করো।</p>}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Mode
          <select className="input mt-1 w-full" value={mode} onChange={e=>setMode(e.target.value)}>
            {MODES.map(m=><option key={m} value={m}>{m[0].toUpperCase()+m.slice(1)}</option>)}
          </select></label>
        <label className="text-sm">Card language
          <select className="input mt-1 w-full" value={lang} onChange={e=>setLang(e.target.value)}>
            <option value="bn">বাংলা</option><option value="en">English</option>
          </select></label>
      </div>
    </section>

    <section className="card p-5 text-center">
      <div className="relative mx-auto my-2" style={{width:300,height:300,maxWidth:"85vw",aspectRatio:"1"}}>
        {names.map((n,i)=>{
          const a=(360/Math.max(names.length,1))*i-90, rad=a*Math.PI/180;
          const x=50+42*Math.cos(rad), y=50+42*Math.sin(rad);
          const active=i===answerer, isDealer=i===dealer;
          return <div key={n} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-3 py-1.5 text-sm font-bold"
            style={{left:x+"%",top:y+"%",background:active?"#ff2e88":isDealer?"#ffd93b":"rgba(255,255,255,.12)",color:isDealer&&!active?"#111":"#fff",boxShadow:active?"0 0 24px #ff2e88":"none"}}>{n}</div>;
        })}
        <div className="absolute left-1/2 top-1/2 text-7xl select-none" aria-hidden
          style={{transform:`translate(-50%,-50%) rotate(${angle}deg)`,transition:spinning?"transform 3.2s cubic-bezier(.12,.8,.08,1)":"none"}}>🍾</div>
      </div>
      <p className="text-xs text-muted">Bottle এর মুখ যার দিকে, সে answerer। Bottle এর পেছন যার দিকে, সে dealer।</p>
      <button className="btn-primary mt-4 px-8 py-3.5 text-lg" disabled={names.length<2||spinning} onClick={spin}>
        <FiRotateCw className={spinning?"animate-spin":""}/> {spinning?"Spinning...":started?"Spin Again":"Spin Bottle"}
      </button>
      {answerer!==null && !spinning && <div className="mt-4 space-y-1">
        <p className="text-lg">🎯 Answerer: <b>{names[answerer]}</b></p>
        <p>🃏 Dealer: <b>{names[dealer]}</b> <span className="text-muted text-sm">(Round {round})</span></p>
        {!card && <div className="mt-3 flex justify-center gap-3">
          <button className="btn-primary px-6 py-3" onClick={()=>deal("truth")}>Truth</button>
          <button className="btn-gold-outline px-6 py-3" onClick={()=>deal("dare")}>Dare</button>
        </div>}
      </div>}
      {card && <div className="mx-auto mt-5 max-w-md rounded-2xl p-5 text-left" style={{background:"linear-gradient(135deg,#3b0764,#831843)",border:"1px solid rgba(255,255,255,.2)"}}>
        <p className="eyebrow">{card.kind.toUpperCase()} · {card.cat}</p>
        <p className="mt-2 text-xl font-bold leading-8">{card.text}</p>
        <p className="mt-2 text-sm text-zinc-300">{card.alt}</p>
        <div className="mt-4 flex gap-2">
          <button className="btn-ghost px-4 py-2 text-sm" onClick={reshuffle}>অন্য card</button>
          <button className="btn-primary px-4 py-2 text-sm" onClick={spin}>Done, next spin</button>
        </div>
      </div>}
    </section>
    <p className="text-center text-sm text-muted">Online room এ খেলতে চাইলে <Link href="/" className="text-primary hover:underline">home page</Link> থেকে login করো।</p>
  </div>;
}
