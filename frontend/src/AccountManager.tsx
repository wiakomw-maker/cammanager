import DataTable from "./DataTable";
import PermissionEditor from "./PermissionEditor";
import { useEffect, useState, FormEvent } from "react";
import { Alert, Autocomplete, Box, Button, Checkbox, Chip, FormControlLabel, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { api, Camera, Recorder } from "./api";

type Rights = { preview: boolean | null; playBack: boolean | null };
type Scope = Rights & { channels: Record<number, Rights> };
type Permissions = { local: Scope; remote: Scope };
type User = { id: string; username: string; level: string };
type Result = { recorder_id: number; recorder_name: string; success: boolean; detail: string };
type Mode = "audit" | "create" | "password" | "edit";

function access(global: boolean | null, channel?: boolean | null) {
  if (global === false || channel === false) return "Nie";
  return channel === true && global === true ? "Tak" : "Brak danych";
}

function CameraAccess({ recorder, user, cameras, grantedOnly }: { recorder: Recorder; user: User; cameras: Camera[]; grantedOnly: boolean }) {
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
  const names = new Map(cameras.filter(c => c.recorder_id === recorder.id).map(c => [c.channel, c.display_name || c.name]));
  const numbers = new Set([...names.keys(), ...Object.keys(rights.local.channels).map(Number), ...Object.keys(rights.remote.channels).map(Number)]);
  const rows = [...numbers].sort((a,b) => a-b).flatMap(n => {
    const permissions = (["remote","local"] as const).flatMap(scope =>
      (["preview","playBack"] as const).map(field => access(rights[scope][field], rights[scope].channels[n]?.[field])));
    if (grantedOnly && !permissions.includes("Tak")) return [];
    return [[n, names.get(n) || "Poza katalogiem kamer", ...permissions]];
  });
  if (!rows.length) return <Typography>{grantedOnly ? "Brak kanałów z potwierdzonym dostępem." : "Brak danych o kanałach."}</Typography>;
  return <DataTable heads={["Kanał", "Kamera", "Podgląd zdalny", "Nagrania zdalnie", "Podgląd lokalny", "Nagrania lokalnie"]} rows={rows}/>;
}

function AccountAudit({ recorders, cameras, rotate }: {
  recorders: Recorder[]; cameras: Camera[]; rotate: (recorderId: number, username: string) => void;
}) {
  const [accounts, setAccounts] = useState<Record<number, User[] | null>>({});
  const [recorderId, setRecorderId] = useState<number | "all">("all");
  const [username, setUsername] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<number, string | null>>({});
  const [grantedOnly, setGrantedOnly] = useState(true);
  useEffect(() => {
    let active = true;
    setAccounts({});
    for (const recorder of recorders) {
      api<User[]>(`/recorders/${recorder.id}/users`).catch(() => null).then(users => {
        if (active) setAccounts(prev => ({...prev, [recorder.id]: users}));
      });
    }
    return () => { active = false; };
  }, [recorders]);

  const usernames = [...new Set(Object.values(accounts).flatMap(users => (users ?? []).map(u => u.username)))].sort((a,b) => a.localeCompare(b,"pl"));
  const devices = recorders.filter(r => recorderId === "all" || r.id === recorderId);
  const matched = devices.filter(r => accounts[r.id]?.some(u => u.username === username));

  return <Stack spacing={2}>
    <Stack direction={{xs:"column", sm:"row"}} spacing={2}>
      <TextField id="audit-recorder" select size="small" label="Rejestrator" value={recorderId} sx={{minWidth:240}}
        onChange={e => setRecorderId(e.target.value === "all" ? "all" : Number(e.target.value))}>
        <MenuItem value="all">Wszystkie rejestratory</MenuItem>
        {recorders.map(r => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
      </TextField>
      <Autocomplete id="audit-username" size="small" sx={{minWidth:250}} options={usernames} value={username}
        onChange={(_, value) => setUsername(value)} noOptionsText="Brak pasujących nazw"
        clearText="Wyczyść" openText="Rozwiń" closeText="Zwiń"
        renderInput={params => <TextField {...params} label="Nazwa użytkownika" placeholder="Wszyscy użytkownicy"/>}/>
    </Stack>
    {username && <Stack spacing={1}>
      <Typography role="status">Rejestratory z potwierdzonym kontem: {matched.length}</Typography>
      <FormControlLabel label="Tylko kanały z potwierdzonym dostępem" control={<Checkbox checked={grantedOnly} onChange={e => setGrantedOnly(e.target.checked)}/>}/>
    </Stack>}
    {devices.map(recorder => {
      const users = accounts[recorder.id];
      if (users === undefined) return <Typography key={recorder.id}>{recorder.name} — wczytywanie kont…</Typography>;
      if (users === null) return <Alert key={recorder.id} severity="warning">{recorder.name} — nie udało się sprawdzić kont.</Alert>;
      const visible = username === null ? users : users.filter(u => u.username === username);
      if (username !== null && !visible.length) return null;
      return <Stack key={recorder.id} component="section" aria-label={recorder.name} spacing={1} sx={{ py: 1 }}>
        <Typography variant="h6">{recorder.name}</Typography>
        {!visible.length && <Typography>Brak kont.</Typography>}
        {visible.map(u => {
          const open = username !== null || expanded[recorder.id] === u.id;
          return <Box key={u.id}><Stack direction="row" spacing={1} alignItems="center">
            {username !== null ? <Typography>{u.username}</Typography> :
              <Button aria-expanded={open} onClick={() => setExpanded(prev => ({...prev,[recorder.id]:open ? null : u.id}))}>{u.username} · Uprawnienia</Button>}
            <Chip label={u.level} size="small"/><Button size="small" onClick={() => rotate(recorder.id,u.username)}>Zmień hasło</Button>
          </Stack>{open && <CameraAccess recorder={recorder} user={u} cameras={cameras} grantedOnly={username !== null && grantedOnly}/>}</Box>;
        })}
      </Stack>;
    })}
    {username && !matched.length && devices.every(r => Array.isArray(accounts[r.id])) &&
      <Typography>Brak konta o tej nazwie na wybranych rejestratorach.</Typography>}
  </Stack>;
}

export default function AccountManager({ recorders, cameras, busy, setBusy }: { recorders: Recorder[]; cameras: Camera[]; busy: boolean; setBusy: (busy: boolean) => void }) {
  const [mode, setMode] = useState<Mode>("audit");
  const [ids, setIds] = useState<number[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operator");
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
  return <Stack spacing={2} sx={{ maxWidth: 1000 }}>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">{([["audit","Konta i uprawnienia"],["edit","Edytuj uprawnienia"],["create","Utwórz konto"],["password","Zmień hasło"]] as const).map(([v,label]) =>
        <Button key={v} disabled={busy} variant={v === mode ? "contained" : "outlined"} onClick={() => changeMode(v)}>{label}</Button>)}</Stack>
      {mode === "edit" ? <PermissionEditor {...{recorders, cameras, busy, setBusy}}/> : mode === "audit" ? <AccountAudit recorders={recorders} cameras={cameras} rotate={(id,name) => {
        changeMode("password"); setUsername(name); setIds([id]);
      }}/> : <Stack component="form" spacing={2} onSubmit={submit}>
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
  </Stack>;
}
