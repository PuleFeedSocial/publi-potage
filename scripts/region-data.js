(function(root){
 function moneyARS(v){
  if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e10)throw Error('Hay precios inválidos. Revisalos antes de publicar.');
  return '$'+v.toLocaleString('es-AR',{maximumFractionDigits:2});
 }
 function resolveBranchLinks(data,id,directory,{branchId}={}){
  const links=(data.locales||[]).filter(l=>l.region_id===id&&(!branchId||l.local_id===branchId));
  return links.map(link=>{
   const matches=(directory||[]).filter(b=>b.id===link.local_id);
   if(matches.length!==1)return {link,branch:null,ambiguous:true};
   return {link,branch:matches[0],ambiguous:false};
  });
 }
 const api={moneyARS,resolveBranchLinks};
 if(typeof module!=='undefined'&&module.exports)module.exports=api; else root.RegionData=api;
})(typeof globalThis!=='undefined'?globalThis:this);
