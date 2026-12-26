import { FormEvent, useEffect, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from "@mui/material";
import { api, Camera } from "./api";

type Osd = {name:string; enabled:boolean; revision:string};

function message(reason: unknown) {
  if (reason instanceof Error) {
    try {
      const detail = JSON.parse(reason.message).detail;
      if (typeof detail === "string") return detail;
    } catch { /* Network errors do not contain an API response. */ }
  }
  return "Nie uzyskano potwierdzenia kamery. Wczytaj dane ponownie.";
}

export default function CameraNameDialog({camera, close, saved, hasNext}: {
  camera: Camera; close: () => void; saved: (c: Camera, next: boolean) => void; hasNext: boolean;
}) {
  const [osd,setOsd] = useState<Osd|null>(null);
  const [name,setName] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [attempt,setAttempt] = useState(0);
  const url = `/cameras/${camera.id}/osd-name`;
  useEffect(() => {
    let active = true;
    setError(""); setOsd(null);
    api<Osd>(url).then(r => {
      if (active) {setOsd(r); setName(r.name);}
    }).catch(e => {if (active) setError(message(e));});
    return () => {active = false;};
  }, [url,attempt]);
  async function save(next:boolean) {
    if (!osd || busy || !name.trim()) return;
    setBusy(true); setError("");
    try {
      const updated = await api<Camera>(url, {method:"PUT", body:JSON.stringify({name:name.trim(),revision:osd.revision})});
      saved(updated,next);
    } catch(e) {setError(message(e)); setOsd(null);}
    finally {setBusy(false);}
  }
  function submit(e: FormEvent) {e.preventDefault(); void save(false);}
  return <Dialog open onClose={busy?undefined:close} fullWidth maxWidth="sm" PaperProps={{component:"form",onSubmit:submit}}>
    <DialogTitle>Nazwa na obrazie kamery</DialogTitle>
    <DialogContent><Stack spacing={2} sx={{pt:1}}>
      <Typography>Kanał {camera.channel} · {camera.ip || camera.name}</Typography>
      {error && <Alert severity="warning" action={<Button onClick={()=>setAttempt(a=>a+1)}>Wczytaj ponownie</Button>}>{error}</Alert>}
      {!osd && !error && <Typography>Odczytywanie nazwy z kamery…</Typography>}
      {osd && <TextField autoFocus fullWidth label="Nazwa OSD" value={name} disabled={busy}
        onFocus={e=>e.target.select()} onChange={e=>setName(e.target.value)} inputProps={{maxLength:255}}
        helperText="Nazwa pojawi się na obrazie na żywo, nowych migawkach i przyszłych nagraniach."/>}
    </Stack></DialogContent>
    <DialogActions><Button disabled={busy} onClick={close}>Anuluj</Button>
      {hasNext && <Button disabled={!osd || busy || !name.trim()} onClick={()=>void save(true)}>Zapisz i następna</Button>}
      <Button variant="contained" type="submit" disabled={!osd || busy || !name.trim()}>{busy ? "Zapisywanie…" : "Zapisz"}</Button>
    </DialogActions></Dialog>;
}
