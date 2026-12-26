import { useEffect, useState, FormEvent } from "react";
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from "@mui/material";
import { api, Camera, Recorder } from "./api";

type Rights = { preview: boolean | null; playBack: boolean | null };
type Scope = Rights & { channels: Record<number, Rights> };
type Permissions = { local: Scope; remote: Scope };
type User = { id: string; username: string; level: string };
type Result = { recorder_id: number; recorder_name: string; success: boolean; detail: string };
type Mode = "audit" | "create" | "password";

function access(global: boolean | null, channel?: boolean | null) {
  if (global === false || channel === false) return "Nie";
  return channel === true && global === true ? "Tak" : "Brak danych";
}

function CameraAccess({ recorder, user, cameras }: { recorder: Recorder; user: User; cameras: Camera[] }) {
  const [rights, setRights] = useState<Permissions | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    api<Permissions>(`/recorders/${recorder.id}/users/${user.id}/permissions`)
      .then(data => { if (active) setRights(data); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [recorder.id, user.id]);
  if (error) return <Alert severity="warning">Rejestrator nie zwrócił uprawnień.</Alert>;
  if (!rights) return <Typography>Wczytywanie uprawnień…</Typography>;
  const names = new Map(cameras.filter(c => c.recorder_id === recorder.id).map(c => [c.channel, c.name]));
  const numbers = new Set([...names.keys(), ...Object.keys(rights.local.channels).map(Number), ...Object.keys(rights.remote.channels).map(Number)]);
  return <Box sx={{ overflowX: "auto" }}><Table size="small">
    <TableHead><TableRow>{["Kanał", "Kamera", "Podgląd zdalny", "Nagrania zdalnie", "Podgląd lokalny", "Nagrania lokalnie"].map(label => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
    <TableBody>{[...numbers].sort((a,b) => a-b).map(n => <TableRow key={n}>
      <TableCell>{n}</TableCell><TableCell>{names.get(n) || "Poza katalogiem kamer"}</TableCell>
      {(["remote","local"] as const).flatMap(scope => (["preview","playBack"] as const).map(field =>
        <TableCell key={scope + field}>{access(rights[scope][field], rights[scope].channels[n]?.[field])}</TableCell>))}
    </TableRow>)}</TableBody>
  </Table></Box>;
}

function RecorderAccounts({ recorder, cameras, rotate }: { recorder: Recorder; cameras: Camera[]; rotate: (name: string) => void }) {
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api<User[]>(`/recorders/${recorder.id}/users`).then(data => { if (active) setUsers(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [recorder.id]);
  return <Stack spacing={1} sx={{ py: 1 }}><Typography variant="h6">{recorder.name}</Typography>
    {error ? <Alert severity="warning">Nie udało się odczytać kont.</Alert> : !users ? "Wczytywanie…" : users.length === 0 ? "Brak kont." : users.map(u =>
      <Box key={u.id}><Stack direction="row" spacing={1} alignItems="center">
        <Button aria-expanded={current === u.id} onClick={() => setCurrent(current === u.id ? null : u.id)}>{u.username} · Uprawnienia</Button>
        <Chip label={u.level} size="small"/><Button size="small" onClick={() => rotate(u.username)}>Zmień hasło</Button>
      </Stack>{current === u.id && <CameraAccess recorder={recorder} user={u} cameras={cameras}/>}</Box>)}
  </Stack>;
}

export default function AccountManager({ recorders, cameras, onClose }: { recorders: Recorder[]; cameras: Camera[]; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("audit");
  const [ids, setIds] = useState<number[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operator");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState("");
  function changeMode(value: Mode) {
    setMode(value); setResults([]); setPassword(""); setIds([]); setError("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !ids.length) return;
    setBusy(true); setError(""); setResults([]);
    try {
      const body = { username, password, recorder_ids: ids, ...(mode === "create" ? { user_level: role } : {}) };
      const response = await api<{results: Result[]}>(mode === "create" ? "/recorders/bulk-users" : "/recorders/user-passwords",
        { method: "POST", body: JSON.stringify(body) });
      setResults(response.results);
    } catch { setError("Nie uzyskano wyniku operacji. Sprawdź konta na urządzeniach przed ponowieniem."); }
    finally { setPassword(""); setBusy(false); }
  }
  return <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="md">
    <DialogTitle>Użytkownicy rejestratorów</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
      <Stack direction="row" spacing={1}>{([["audit","Konta i uprawnienia"],["create","Utwórz konto"],["password","Zmień hasło"]] as const).map(([v,label]) =>
        <Button key={v} disabled={busy} variant={v === mode ? "contained" : "outlined"} onClick={() => changeMode(v)}>{label}</Button>)}</Stack>
      {mode === "audit" ? recorders.map(r => <RecorderAccounts key={r.id} recorder={r} cameras={cameras} rotate={name => {
        changeMode("password"); setUsername(name); setIds([r.id]);
      }}/>) : <Stack component="form" spacing={2} onSubmit={submit}>
        <TextField required label="Nazwa użytkownika" value={username} disabled={busy} onChange={e => setUsername(e.target.value)}
          inputProps={{ maxLength: 32, pattern: "[A-Za-z0-9_.\\-]+" }}/>
        <TextField required label="Nowe hasło" type="password" autoComplete="new-password" value={password} disabled={busy}
          onChange={e => setPassword(e.target.value)} inputProps={{ minLength: 8, maxLength: 64 }}/>
        {mode === "create" && <TextField select label="Rola" value={role} disabled={busy} onChange={e => setRole(e.target.value)}>
          <MenuItem value="operator">Operator</MenuItem><MenuItem value="viewer">Użytkownik (Viewer)</MenuItem></TextField>}
        <Typography variant="subtitle1">Rejestratory docelowe</Typography>
        {recorders.map(r => <FormControlLabel key={r.id} label={r.name} control={<Checkbox disabled={busy} checked={ids.includes(r.id)}
          onChange={e => setIds(prev => e.target.checked ? [...prev,r.id] : prev.filter(id => id !== r.id))}/>}/>)}
        <Button variant="contained" type="submit" disabled={busy || !ids.length}>{busy ? "Zapisywanie…" : mode === "create" ? "Utwórz konto" : "Zmień hasło"} ({ids.length})</Button>
        {error && <Alert severity="error">{error}</Alert>}
        {results.map(r => <Alert key={r.recorder_id} severity={r.success ? "success" : "warning"}>{r.recorder_name} — {r.detail}</Alert>)}
      </Stack>}
    </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={onClose}>Zamknij</Button></DialogActions>
  </Dialog>;
}
