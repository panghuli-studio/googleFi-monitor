(() => {
 const defaults={lang:'zh',theme:'dark',data:'sample',platform:'ios'};
 const params=new URLSearchParams(location.search);
 let state={...defaults};
 try {state={...state,...JSON.parse(sessionStorage.getItem('fi-mobile-design')||'{}')}} catch {}
 for(const k of Object.keys(defaults)) if(params.has(k)) state[k]=params.get(k);
 window.PROTO_STATE={get:()=>state,set:patch=>{state={...state,...patch};try {sessionStorage.setItem('fi-mobile-design',JSON.stringify(state))} catch {} document.dispatchEvent(new Event('proto:state'))}};
})();