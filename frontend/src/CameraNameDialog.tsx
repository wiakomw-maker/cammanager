import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from "@mui/material";
import { api, Camera } from "./api";
export default function CameraNameDialog({camera,close,saved}:{camera:Camera;close:()=>void;saved:(c:Camera)=>void}) {
  const [name,setName]=useState(camera.display_name ?? camera.name);
  const [busy,setBusy]=useState(false), [error,setError]=useState(false);
  async function save(value:string|null) {
    setBusy(true);setError(false);
    try { saved(await api<Camera>(`/cameras/${camera.id}/name`,{method:"PATCH",body:JSON.stringify({display_name:value})})); }
    catch {setError(true);}
    finally {setBusy(false);}
  }
  return <Dialog open onClose={busy?undefined:close} maxWidth="sm" fullWidth><DialogTitle>Nazwa kamery w panelu</DialogTitle>
    <DialogContent><TextField autoFocus fullWidth margin="normal" label="Nazwa" value={name} onChange={e=>setName(e.target.value)}
      inputProps={{maxLength:255}} helperText={`Nazwa z rejestratora: ${camera.name}`}/>
    {error && <Alert severity="error">Nie udało się zapisać nazwy.</Alert>}</DialogContent>
    <DialogActions><Button disabled={busy} onClick={close}>Anuluj</Button><Button disabled={busy || !camera.display_name} onClick={()=>void save(null)}>Przywróć nazwę urządzenia</Button>
    <Button variant="contained" disabled={busy || !name.trim()} onClick={()=>void save(name.trim())}>Zapisz</Button></DialogActions></Dialog>;
}
