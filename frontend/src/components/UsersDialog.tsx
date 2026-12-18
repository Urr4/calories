import { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItemButton, ListItemText, Stack, TextField } from '@mui/material';
import { errorMessage, setCurrentUserId, usersApi } from '../api/client';
import type { AppUser } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

// Switches or creates users; ingredients and dishes are shared, everything personal is per user.
export default function UsersDialog({ open, onClose }: Props) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [currentId, setCurrentId] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    usersApi.list().then((r) => { setUsers(r.users); setCurrentId(r.currentId); }).catch(() => {});
  }, [open]);

  const switchTo = (id: string) => {
    setCurrentUserId(id);
    window.location.reload();
  };

  const create = async () => {
    try {
      switchTo((await usersApi.create(name.trim())).id);
    } catch (err) {
      setError(errorMessage(err, 'Nutzer konnte nicht angelegt werden.'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Nutzer</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        <List dense>
          {users.map((u) => (
            <ListItemButton key={u.id} selected={u.id === currentId} onClick={() => u.id === currentId ? onClose() : switchTo(u.id)}>
              <ListItemText primary={u.name} secondary={u.id === currentId ? 'aktiv' : undefined} />
            </ListItemButton>
          ))}
        </List>
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <TextField size="small" label="Neuer Nutzer" value={name} onChange={(e) => setName(e.target.value)} fullWidth />
          <Button variant="contained" onClick={create} disabled={!name.trim()}>Anlegen</Button>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Schließen</Button>
      </DialogActions>
    </Dialog>
  );
}
