import { useEffect, useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { api, Camera, Recorder } from "./api";
import DataTable from "./DataTable";

type Field = "preview" | "playBack";
type Bits = Record<Field, boolean | null>;
type Rights = Bits & { revision: string; channels: Record<number, Bits> };
type User = { id: string; username: string; level: string };
type Device = { recorder: Recorder; users: User[]; failed?: boolean };
type Draft = { device: Device; url: string; rights?: Rights; changes: Record<number, Partial<Record<Field, boolean>>>; message?: string; reload?: boolean };
const fields: Field[] = ["preview", "playBack"];

export default function PermissionEditor({ recorders, cameras, busy, setBusy }: {
  recorders: Recorder[]; cameras: Camera[]; busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [user, setUser] = useState("");
  const [scope, setScope] = useState("remote");
  useEffect(() => {
    let active = true;
    Promise.all(recorders.map(async recorder => {
      try { return { recorder, users: await api<User[]>(`/recorders/${recorder.id}/users`) }; }
      catch { return { recorder, users: [], failed: true }; }
    })).then(data => { if (active) setDevices(data); });
    return () => { active = false; };
  }, [recorders]);
  const names = [...new Set(devices.flatMap(d => d.users.filter(u => !["admin","administrator"].includes(u.level?.toLowerCase())).map(u => u.username)))].sort();
  return <Stack spacing={2}>
    {devices.filter(d => d.failed).map(d => <Alert key={d.recorder.id} severity="warning">Brak listy kont: {d.recorder.name}</Alert>)}
    <TextField select label="Użytkownik" value={user} disabled={busy} onChange={e => setUser(e.target.value)}>
      {names.map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}
    </TextField>
    <TextField select label="Rodzaj dostępu" value={scope} disabled={busy} onChange={e => setScope(e.target.value)}>
      <MenuItem value="remote">Zdalny — przez sieć</MenuItem><MenuItem value="local">Lokalny — przy rejestratorze</MenuItem>
    </TextField>
    {user && <Selection key={user + scope} {...{user, scope, cameras, busy, setBusy}} devices={devices.filter(d => d.users.some(u => u.username === user && !["admin","administrator"].includes(u.level?.toLowerCase())))}/>}
  </Stack>;
}

function Selection({ devices, user, scope, cameras, busy, setBusy }: {
  devices: Device[]; user: string; scope: string; cameras: Camera[]; busy: boolean; setBusy: (b: boolean) => void;
}) {
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [review, setReview] = useState(false);
  async function load(d: Device) {
    const id = d.recorder.id;
    const uid = d.users.find(u => u.username === user)!.id;
    const url = `/recorders/${id}/users/${uid}/access/${scope}`;
    const draft: Draft = {device:d, url, changes:{}};
    setDrafts(prev => ({...prev, [id]:draft}));
    setBusy(true); setReview(false);
    try { draft.rights = await api<Rights>(url + "?username=" + encodeURIComponent(user)); }
    catch { draft.message = "Błąd odczytu. Wczytaj ponownie."; draft.reload = true; }
    finally { setDrafts(prev => ({...prev, [id]:draft})); setBusy(false); }
  }
  function toggle(id: number, n: number, field: Field, value: boolean) {
    const d = drafts[id], rights = d.rights!;
    const changes = {...d.changes}, patch = {...changes[n]};
    if (value === (rights[field] && rights.channels[n][field])) delete patch[field];
    else patch[field] = value;
    if (Object.keys(patch).length) changes[n] = patch; else delete changes[n];
    setDrafts({...drafts, [id]:{...d, changes, message:undefined}}); setReview(false);
  }
  const pending = Object.values(drafts).filter(d => !d.reload && Object.keys(d.changes).length);
  async function save() {
    setBusy(true);
    try {
      await Promise.all(pending.map(async d => {
        let next: Draft;
        try {
          const rights = await api<Rights>(d.url, {method:"PATCH", body:JSON.stringify({username:user, revision:d.rights!.revision, changes:d.changes})});
          next = {...d, rights, changes:{}, message:"Zapis potwierdzony odczytem."};
        } catch { next = {...d, reload:true, message:"Nie potwierdzono zapisu. Wczytaj bieżące prawa przed dalszą edycją."}; }
        setDrafts(prev => ({...prev,[d.device.recorder.id]:next}));
      }));
    } finally { setBusy(false); setReview(false); }
  }
  return <Stack spacing={2}>{devices.map(d => {
    const id=d.recorder.id, draft=drafts[id], rights=draft?.rights;
    const names=new Map(cameras.filter(c => c.recorder_id === id).map(c => [c.channel,c.display_name || c.name]));
    return <Box key={id}><FormControlLabel label={d.recorder.name} control={<Checkbox checked={!!draft} disabled={busy}
      onChange={e => { if(e.target.checked) void load(d); else { const next={...drafts}; delete next[id]; setDrafts(next); setReview(false); } }}/>}/>
      {draft && !rights && !draft.message && <Typography>Wczytywanie kanałów…</Typography>}
      {draft?.message && <Alert severity={draft.reload ? "warning" : "success"}>{draft.message}</Alert>}
      {draft?.reload && <Button disabled={busy} onClick={() => void load(d)}>Wczytaj ponownie</Button>}
      {rights && <DataTable values={Object.fromEntries(fields.map((f,index) => [index+2,
        Object.entries(rights.channels).map(([n,bits]) => bits[f] === null || rights[f] === null ? null :
          Number(draft.changes[Number(n)]?.[f] ?? Boolean(rights[f] && bits[f])))]))} heads={["Kanał","Kamera","Podgląd na żywo","Odtwarzanie nagrań"]} rows={Object.entries(rights.channels).map(([key,bits]) => {
        const n=Number(key);
        return [n,names.get(n) || "Poza katalogiem kamer",...fields.map(f => {
          const known=bits[f] !== null && rights[f] !== null;
          const checked=draft.changes[n]?.[f] ?? Boolean(rights[f] && bits[f]);
          return known ? <Checkbox key={f} checked={checked} disabled={busy || draft.reload} inputProps={{"aria-label":`${d.recorder.name}, kanał ${n}, ${f === "preview" ? "podgląd" : "odtwarzanie"}`}} onChange={e => toggle(id,n,f,e.target.checked)}/> : "Brak danych";
        })];
      })}/>}
    </Box>;
  })}
  {pending.length > 0 && <Button disabled={busy} variant="outlined" onClick={() => setReview(true)}>Podsumuj zmiany</Button>}
  {review && <Box><Typography variant="h6">Zmiany dla {user}</Typography>{pending.map(d =>
    <Box key={d.device.recorder.id}><strong>{d.device.recorder.name}</strong>{Object.entries(d.changes).map(([n,patch]) =>
      <Typography key={n}>Kanał {n} · {fields.filter(f => f in patch).map(f => (f === "preview" ? "Podgląd" : "Odtwarzanie") + (patch[f] ? " — nadaj" : " — odbierz")).join(", ")}</Typography>)}</Box>)}
    <Button disabled={busy} variant="contained" onClick={() => void save()}>Zapisz na wybranych rejestratorach ({pending.length})</Button>
  </Box>}</Stack>;
}
