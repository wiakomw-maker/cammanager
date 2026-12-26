import { ReactNode, useState } from "react";
import { Paper, Table, TableHead, TableBody, TableCell, TableRow, TableSortLabel } from "@mui/material";
type Value = string | number | null;
const collator = new Intl.Collator("pl", { numeric:true, sensitivity:"base" });
export default function DataTable({heads, rows, values = {}, actions = [], onRowClick}: {
  heads:string[]; rows:ReactNode[][]; values?:Record<number,Value[]>; actions?:number[]; onRowClick?:(sourceIndex:number)=>void;
}) {
  const [sort,setSort]=useState<{head:string; dir:"asc"|"desc"}|null>(null);
  const column=heads.indexOf(sort?.head || "");
  const entries=rows.map((row,i)=>({row,i}));
  const value=(i:number,col:number):Value => {
    if (values[col]) return values[col][i];
    const raw=rows[i][col];
    return typeof raw === "number" || typeof raw === "string" ? raw : null;
  };
  if(column>=0 && !actions.includes(column)) entries.sort((a,b)=>{
    const x=value(a.i,column), y=value(b.i,column);
    if(x===null || y===null) return Number(x===null)-Number(y===null);
    const cmp=typeof x==="number" && typeof y==="number" ? x-y : collator.compare(String(x),String(y));
    return sort?.dir==="desc" ? -cmp : cmp;
  });
  return <Paper sx={{overflowX:"auto"}}><Table size="small"><TableHead><TableRow>{heads.map((h,col)=>{
    const enabled=!actions.includes(col) && (values[col] || rows.some((_,i)=>value(i,col)!==null));
    return <TableCell key={h} sortDirection={column===col && sort ? sort.dir : false}>{enabled ?
      <TableSortLabel active={column===col} direction={column===col && sort ? sort.dir : "asc"}
       onClick={()=>setSort({head:h,dir:sort?.head===h && sort.dir==="asc" ? "desc":"asc"})}>{h}</TableSortLabel> : h}</TableCell>;
  })}</TableRow></TableHead><TableBody>{entries.map(({row,i})=><TableRow key={i} hover={!!onRowClick}>
    {row.map((v,j) => <TableCell key={j} sx={{cursor:onRowClick && !actions.includes(j) ? "pointer" : undefined}}
      onClick={onRowClick && !actions.includes(j) ? event => {
        if (!(event.target as Element).closest("button,a,input,select,textarea,[role=button]")) onRowClick(i);
      } : undefined}>{v}</TableCell>)}
  </TableRow>)}</TableBody></Table></Paper>;
}
