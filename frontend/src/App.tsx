import DataTable from "./DataTable";
import CameraNameDialog from "./CameraNameDialog";
import AccountManager from "./AccountManager";
import AddIcon from "@mui/icons-material/Add";
import CamerasIcon from "@mui/icons-material/Videocam";
import DashboardIcon from "@mui/icons-material/Dashboard";
import RecordersIcon from "@mui/icons-material/Dns";
import RefreshIcon from "@mui/icons-material/Refresh";
import SyncIcon from "@mui/icons-material/Sync";
import DeleteIcon from "@mui/icons-material/Delete";
import UsersIcon from "@mui/icons-material/People";
import {
  Alert, AppBar, Box, Button, ButtonBase, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText, MenuItem,
  Paper, Snackbar, Stack, TextField, Toolbar,
  Typography,
} from "@mui/material";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from "react";

import { api, Camera, Recorder, snapshotUrl } from "./api";

type View = "dashboard" | "recorders" | "cameras";
type CameraStatus = "online" | "offline" | "unknown";

function cameraStatus(camera: Camera): CameraStatus {
  if (camera.online) return "online";
  return camera.status === "offline" ? "offline" : "unknown";
}

const drawerWidth = 244;

const statusChip = (value: string | null | boolean) => {
  const online = value === "online" || value === true;
  const label = online ? "online" : value === false || value === "offline" ? "offline" : value || "nieznany";
  return <Chip size="small" color={online ? "success" : label === "offline" ? "error" : "default"} label={label} />;
};
const bytes = (value: number | null) => value === null ? "—" : `${(value / 1024 ** 3).toFixed(1)} GB`;

export default function App() {
  const [view, setView] = useState<View>("dashboard");
  const [recorders, setRecorders] = useState<Recorder[]>([]);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [recorderFilter, setRecorderFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<CameraStatus | "all">("all");
  const [recorderStatus, setRecorderStatus] = useState<"all" | "online" | "offline">("all");
  const filteredRecorders = recorders.filter(r => recorderStatus === "all" || r.status === recorderStatus);

  function openRecorders(status: "all" | "online" | "offline") {
    setRecorderStatus(status);
    setView("recorders");
  }

  const filteredCameras = cameras.filter(camera =>
    (recorderFilter === "all" || camera.recorder_id === recorderFilter) &&
    (statusFilter === "all" || cameraStatus(camera) === statusFilter));

  function openCameras(id: number | "all", status: CameraStatus | "all" = "all") {
    setRecorderFilter(id);
    setStatusFilter(status);
    setView("cameras");
  }

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addingRecorder, setAddingRecorder] = useState(false);
  const [renaming, setRenaming] = useState<Camera | null>(null);
  const nextCamera = renaming ? cameras.filter(c => c.recorder_id === renaming.recorder_id && c.channel > renaming.channel)
    .sort((a,b) => a.channel-b.channel)[0] : undefined;
  const [snapshot, setSnapshot] = useState<Camera | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Recorder | null>(null);
  const [usersRecorder, setUsersRecorder] = useState<Recorder | null>(null);
  const [bulkUsersOpen, setBulkUsersOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [recorderData, cameraData] = await Promise.all([
        api<Recorder[]>("/recorders"), api<Camera[]>("/cameras"),
      ]);
      setRecorders(recorderData); setCameras(cameraData);
      setRecorderFilter(current => recorderData.some(r => r.id === current) ? current : "all");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Nie udało się pobrać danych."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refreshCatalog() {
      if (document.visibilityState === "visible") {
        try {
          const latest = await api<Camera[]>("/cameras");
          if (active) setCameras(latest);
        } catch { /* Keep the last catalog until the next successful read. */ }
      }
      if (active) timer = setTimeout(refreshCatalog, 15000);
    }
    timer = setTimeout(refreshCatalog, 15000);
    return () => {active = false; clearTimeout(timer);};
  }, []);

  const action = async (path: string, success: string) => {
    try { await api(path, { method: "POST" }); await load(); setError(success); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Operacja nie powiodła się."); }
  };
  const deleteRecorder = async () => {
    if (!deleteTarget) return;
    try { await api(`/recorders/${deleteTarget.id}`, { method: "DELETE" }); setDeleteTarget(null); await load(); setError("Rejestrator i przypisane kamery zostały usunięte."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Nie udało się usunąć rejestratora."); }
  };
  const names = useMemo(() => ({
    recorder: new Map(recorders.map((item) => [item.id, item.name])),
  }), [recorders]);

  const menu: Array<[View, string, ReactNode]> = [
    ["dashboard", "Pulpit", <DashboardIcon />],
    ["recorders", "Rejestratory", <RecordersIcon />],
    ["cameras", "Kamery", <CamerasIcon />],
  ];
  const title = menu.find(([key]) => key === view)?.[1] ?? "CAM Manager";

  return <Box sx={{ display: "flex", minHeight: "100vh" }}>
    <AppBar position="fixed" sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}>
      <Toolbar><Typography variant="h6" sx={{ fontWeight: 700, letterSpacing: 0.4 }}>CAM Manager</Typography><Box sx={{ flexGrow: 1 }} /><Button color="inherit" startIcon={<RefreshIcon />} onClick={() => void load()}>Odśwież</Button></Toolbar>
    </AppBar>
    <Drawer variant="permanent" sx={{ width: drawerWidth, flexShrink: 0, "& .MuiDrawer-paper": { width: drawerWidth, boxSizing: "border-box" } }}>
      <Toolbar /><List>{menu.map(([key, label, icon]) => <ListItemButton key={key} selected={view === key} onClick={() => setView(key)}><ListItemIcon>{icon}</ListItemIcon><ListItemText primary={label} /></ListItemButton>)}</List>
    </Drawer>
    <Box component="main" sx={{ flexGrow: 1, p: 3, bgcolor: "background.default" }}><Toolbar />
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 3 }}><Typography variant="h4">{title}</Typography>
        {view === "recorders" && <Stack direction="row" spacing={1}><Button variant="outlined" startIcon={<UsersIcon />} onClick={() => setBulkUsersOpen(true)}>Konta i uprawnienia</Button><Button variant="contained" startIcon={<AddIcon />} onClick={() => setAddingRecorder(true)}>Dodaj</Button></Stack>}
      </Stack>
      {view === "recorders" && <Stack direction="row" spacing={2} sx={{ mb: 2 }} alignItems="center">
        <TextField id="filter-recorder-status" select size="small" label="Status rejestratora"
          value={recorderStatus} onChange={event => setRecorderStatus(event.target.value as typeof recorderStatus)}>
          <MenuItem value="all">Wszystkie statusy</MenuItem><MenuItem value="online">Online</MenuItem>
          <MenuItem value="offline">Offline</MenuItem>
        </TextField>
        <Typography role="status">Liczba rejestratorów: {filteredRecorders.length}</Typography>
      </Stack>}
      {view === "cameras" && <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2 }} alignItems={{ sm: "center" }}>
        <TextField id="filter-recorder" select size="small" label="Rejestrator" value={recorderFilter} sx={{ minWidth: 240 }}
          onChange={event => setRecorderFilter(event.target.value === "all" ? "all" : Number(event.target.value))}>
          <MenuItem value="all">Wszystkie rejestratory</MenuItem>
          {recorders.map(r => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
        </TextField>
        <TextField id="filter-camera-status" select size="small" label="Status kamery" value={statusFilter} sx={{ minWidth: 165 }}
          onChange={event => setStatusFilter(event.target.value as CameraStatus | "all")}>
          <MenuItem value="all">Wszystkie statusy</MenuItem><MenuItem value="online">Online</MenuItem>
          <MenuItem value="offline">Offline</MenuItem><MenuItem value="unknown">Nieznany</MenuItem>
        </TextField>
        <Typography role="status">Liczba kamer: {filteredCameras.length}</Typography>
      </Stack>}
      {loading ? <Box sx={{ textAlign: "center", py: 10 }}><CircularProgress /></Box> : <Content view={view} onOpenCameras={openCameras} onOpenRecorders={openRecorders} recorders={view === "recorders" ? filteredRecorders : recorders} cameras={view === "cameras" ? filteredCameras : cameras} names={names} onRefresh={(id) => void action(`/recorders/${id}/refresh`, "Dane rejestratora odświeżone.")} onSync={(id) => void action(`/recorders/${id}/sync`, "Kamery zostały zsynchronizowane.")} onRename={setRenaming} onSnapshot={setSnapshot} onDelete={setDeleteTarget} onUsers={setUsersRecorder} />}
    </Box>
    {renaming && <CameraNameDialog key={renaming.id} camera={renaming} hasNext={!!nextCamera} close={() => setRenaming(null)} saved={(updated, next) => { setCameras(prev => prev.map(c => c.id === updated.id ? updated : c)); setRenaming(next ? nextCamera ?? null : null); }}/>}
    {addingRecorder && <AddRecorderDialog onClose={() => setAddingRecorder(false)} onCreated={() => { setAddingRecorder(false); void load(); }} onError={setError} />}
    <Dialog open={snapshot !== null} onClose={() => setSnapshot(null)} maxWidth="md" fullWidth><DialogTitle>Snapshot: {snapshot?.display_name || snapshot?.name}</DialogTitle><DialogContent>{snapshot && <Box component="img" src={snapshotUrl(snapshot.recorder_id, snapshot.id)} alt={`Snapshot ${snapshot.display_name || snapshot.name}`} sx={{ display: "block", width: "100%" }} />}</DialogContent></Dialog>
    <Dialog open={deleteTarget !== null} onClose={() => setDeleteTarget(null)}><DialogTitle>Usunąć rejestrator?</DialogTitle><DialogContent><Typography>Usunięty zostanie „{deleteTarget?.name}” oraz wszystkie przypisane do niego kamery. Tej operacji nie można cofnąć.</Typography></DialogContent><DialogActions><Button onClick={() => setDeleteTarget(null)}>Anuluj</Button><Button color="error" variant="contained" onClick={() => void deleteRecorder()}>Usuń</Button></DialogActions></Dialog>
    <UsersDialog recorder={usersRecorder} onClose={() => setUsersRecorder(null)} onError={setError} />
    {bulkUsersOpen && <AccountManager recorders={recorders} cameras={cameras} onClose={() => setBulkUsersOpen(false)} />}
    <Snackbar open={error !== null} autoHideDuration={5000} onClose={() => setError(null)}><Alert severity={error?.includes("odświeżone") || error?.includes("zsynchronizowane") ? "success" : "error"} onClose={() => setError(null)}>{error}</Alert></Snackbar>
  </Box>;
}

function Content({ view, onOpenRecorders, onOpenCameras, recorders, cameras, names, onRefresh, onSync, onSnapshot, onRename, onDelete, onUsers }: { view: View; onOpenRecorders: (status: "all" | "online" | "offline") => void; onOpenCameras: (id: number | "all", status?: CameraStatus | "all") => void; recorders: Recorder[]; cameras: Camera[]; names: { recorder: Map<number, string> }; onRefresh: (id: number) => void; onSync: (id: number) => void; onSnapshot: (camera: Camera) => void; onRename: (camera: Camera) => void; onDelete: (recorder: Recorder) => void; onUsers: (recorder: Recorder) => void }) {
  if (view === "dashboard") {
    const totals = { online: 0, offline: 0, unknown: 0 };
    for (const camera of cameras) totals[cameraStatus(camera)]++;
    return <Stack direction={{ xs: "column", md: "row" }} spacing={2} useFlexGap flexWrap="wrap">
      {([
        ["Rejestratory", "all"], ["Kamery", "all"],
        ["Rejestratory", "online"], ["Rejestratory", "offline"],
        ["Kamery", "online"], ["Kamery", "offline"],
      ] as const).map(([group, status]) => {
        const isCamera = group === "Kamery";
        const count = status === "all"
          ? (isCamera ? cameras.length : recorders.length)
          : (isCamera ? totals[status] : recorders.filter(r => r.status === status).length);
        const color = status === "online" ? "success.main" : status === "offline" && count > 0 ? "error.main" : "text.primary";
        return <Paper key={group + status} sx={{ display: "flex", flex: 1 }}>
          <ButtonBase onClick={() => isCamera ? onOpenCameras("all", status) : onOpenRecorders(status)}
            sx={{ p: 3, width: "100%", flexDirection: "column", alignItems: "flex-start", color,
                  borderRadius: "inherit", "&:hover": { bgcolor: "action.hover" },
                  "&.Mui-focusVisible": { outline: "2px solid currentColor" } }}>
            <Typography component="span">{status === "all" ? group : group + " " + status}</Typography>
            <Typography component="span" variant="h3">{count}</Typography>
          </ButtonBase>
        </Paper>;
      })}
    </Stack>;
  }
  if (view === "recorders") {
    if (!recorders.length) return <Typography>Brak rejestratorów spełniających wybrane kryteria.</Typography>;
    const counts = new Map<number, { online: number; offline: number }>();
    for (const camera of cameras) {
      const status = cameraStatus(camera);
      if (status === "unknown") continue;
      const count = counts.get(camera.recorder_id) ?? { online: 0, offline: 0 };
      count[status]++;
      counts.set(camera.recorder_id, count);
    }
    const countButton = (recorder: Recorder, status: "online" | "offline") => {
      const count = counts.get(recorder.id)?.[status] ?? 0;
      return <Button key={status} size="small" color={status === "online" ? "primary" : count > 0 ? "error" : "inherit"} aria-label={`Kamery ${status}: ${count}, ${recorder.name}`}
        onClick={() => onOpenCameras(recorder.id, status)}>{count}</Button>;
    };
    return <DataTable onRowClick={index => onOpenCameras(recorders[index].id)} actions={[7]}
      heads={["Nazwa", "Adres", "Status", "Kamery online", "Kamery offline", "HDD", "Temperatura", "Akcje"]}
      values={{
        0:recorders.map(r => r.name), 2:recorders.map(r => r.status),
        3:recorders.map(r => counts.get(r.id)?.online ?? 0), 4:recorders.map(r => counts.get(r.id)?.offline ?? 0),
        5:recorders.map(r => r.hdd_free_bytes), 6:recorders.map(r => r.temperature_celsius),
      }}
      rows={recorders.map(item => [
        <Button key={item.id} sx={{textTransform:"none"}} onClick={() => onOpenCameras(item.id)}>{item.name}</Button>,
        `${item.ip}:${item.port}`, statusChip(item.status), countButton(item, "online"), countButton(item, "offline"),
        `${bytes(item.hdd_free_bytes)} / ${bytes(item.hdd_total_bytes)}`,
        item.temperature_celsius === null ? "—" : `${item.temperature_celsius} °C`,
        <Stack key={item.id} direction="row">
          <IconButton title="Użytkownicy" onClick={() => onUsers(item)}><UsersIcon /></IconButton>
          <IconButton title="Odśwież" onClick={() => onRefresh(item.id)}><RefreshIcon /></IconButton>
          <IconButton title="Synchronizuj kamery" onClick={() => onSync(item.id)}><SyncIcon /></IconButton>
          <IconButton title="Usuń rejestrator" color="error" onClick={() => onDelete(item)}><DeleteIcon /></IconButton>
        </Stack>,
      ])}/>;
  }
  if (!cameras.length) return <Typography>Brak kamer spełniających wybrane kryteria.</Typography>;
  return <DataTable actions={[6]} values={{5:cameras.map(cameraStatus)}} heads={["Kanał", "Nazwa", "Rejestrator", "Adres IP", "Model", "Status", "Akcje"]} rows={cameras.map((item) => [item.channel, item.display_name || item.name, names.recorder.get(item.recorder_id) || item.recorder_id, item.ip || "—", item.model || "—", statusChip(cameraStatus(item) === "unknown" ? "nieznany" : cameraStatus(item)), <Stack key={item.id} direction="row"><Button size="small" onClick={() => onSnapshot(item)}>Podgląd</Button><Button size="small" onClick={() => onRename(item)}>Zmień nazwę</Button></Stack>])} />;
}



type RecorderUser = { id: string | null; username: string; level: string | null; has_stored_password: boolean };

function UsersDialog({ recorder, onClose, onError }: { recorder: Recorder | null; onClose: () => void; onError: (message: string) => void }) {
  const [users, setUsers] = useState<RecorderUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  useEffect(() => { if (!recorder) return; setLoading(true); api<RecorderUser[]>(`/recorders/${recorder.id}/users`).then(setUsers).catch((cause: unknown) => onError(cause instanceof Error ? cause.message : "Nie udało się pobrać użytkowników.")).finally(() => setLoading(false)); }, [recorder, onError]);
  const reveal = (username: string) => { if (!recorder) return; api<{ password: string }>(`/recorders/${recorder.id}/users/${encodeURIComponent(username)}/reveal-password`, { method: "POST" }).then((data) => setRevealed(data.password)).catch((cause: unknown) => onError(cause instanceof Error ? cause.message : "Nie udało się odczytać hasła.")); };
  const rows: ReactNode[][] = users.map((item) => [
    item.id || "—",
    item.username,
    item.level || "—",
    item.has_stored_password ? <Button key={item.username} size="small" onClick={() => reveal(item.username)}>Pokaż</Button> : "nie zapisano",
  ]);
  return (
    <Dialog open={recorder !== null} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Użytkownicy: {recorder?.name}</DialogTitle>
      <DialogContent><Stack spacing={2}>
        {revealed && <Alert severity="warning">Hasło: {revealed}</Alert>}
        {loading ? <Box sx={{ textAlign: "center", py: 3 }}><CircularProgress /></Box> : <DataTable actions={[3]} heads={["ID", "Nazwa użytkownika", "Rola", "Hasło"]} rows={rows} />}
      </Stack></DialogContent>
      <DialogActions><Button onClick={onClose}>Zamknij</Button></DialogActions>
    </Dialog>
  );
}



function AddRecorderDialog({ onClose, onCreated, onError }: { onClose: () => void; onCreated: () => void; onError: (message: string) => void }) {
  const [form, setForm] = useState({ name: "", ip: "", port: "443", username: "", password: "", https: true });
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await api("/recorders", { method: "POST", body: JSON.stringify({ ...form, port: Number(form.port) }) });
      onCreated();
    } catch { onError("Nie udało się dodać rejestratora."); }
    finally { setSaving(false); }
  }
  return <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" PaperProps={{ component: "form", onSubmit: submit }}>
    <DialogTitle>Dodaj rejestrator</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
      {([["name","Nazwa","text"],["ip","Adres IP","text"],["port","Port","number"],["username","Użytkownik","text"],["password","Hasło","password"]] as const).map(([field,label,type]) =>
        <TextField key={field} required label={label} type={type} value={form[field]} disabled={saving}
          onChange={e => setForm({...form,[field]:e.target.value})} />)}
      <TextField select label="Protokół" value={form.https ? "https" : "http"} disabled={saving}
        onChange={e => setForm({...form,https:e.target.value==="https"})}>
        <MenuItem value="https">HTTPS</MenuItem><MenuItem value="http">HTTP</MenuItem>
      </TextField>
    </Stack></DialogContent><DialogActions><Button disabled={saving} onClick={onClose}>Anuluj</Button>
      <Button disabled={saving} type="submit" variant="contained">Zapisz</Button></DialogActions></Dialog>;
}
