export function sortableNumber(value) {
  if(typeof value==='number') return Number.isFinite(value)?value:null
  if(typeof value!=='string') return null
  const n=value.trim().replace(/[\u061c\u200e\u200f,٬]/g,'').replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/−/g,'-').replace('٫','.').replace(/\s*[%٪]$/,'')
  return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(n)&&Number.isFinite(Number(n))?Number(n):null
}
export function sortNumericRows(rows, get, direction) {
  const sign=direction==='asc'?1:-1
  return rows.map((row,index)=>({row,index,value:sortableNumber(get(row))})).sort((a,b)=>{
    if(a.value===null) return b.value===null?a.index-b.index:1
    if(b.value===null) return -1
    return (a.value-b.value)*sign || a.index-b.index
  }).map(({row})=>row)
}
