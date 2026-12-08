import { useEffect, useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField,
} from '@mui/material';
import { errorMessage, profileApi } from '../api/client';
import type { ActivityLevel, Profile } from '../types';

const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  none: 'Keine (sitzend, kaum Sport)',
  low: 'Wenig (1–3x Sport/Woche)',
  moderate: 'Moderat (3–5x Sport/Woche)',
  high: 'Hoch (6–7x Sport/Woche)',
  very_high: 'Sehr hoch (körperliche Arbeit + Sport)',
};

interface Props {
  open: boolean;
  profile: Profile | null;
  onClose: () => void;
  onSaved: (profile: Profile) => void;
}

const num = (s: string) => Number(s.replace(',', '.'));

export default function ProfileConfigDialog({ open, profile, onClose, onSaved }: Props) {
  const [birthDate, setBirthDate] = useState('');
  const [activity, setActivity] = useState<ActivityLevel>('none');
  const [height, setHeight] = useState('');
  const [loss, setLoss] = useState('');
  const [hand, setHand] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && profile) {
      setBirthDate(profile.birthDate);
      setActivity(profile.activity);
      setHeight(String(profile.heightCm));
      setLoss(String(profile.weeklyLossKg).replace('.', ','));
      setHand(String(profile.handCm).replace('.', ','));
      setError(null);
    }
  }, [open, profile]);

  const valid = !!birthDate && num(height) >= 100 && num(height) <= 250 && num(loss) >= 0 && num(loss) <= 1.5 && num(hand) >= 12 && num(hand) <= 25;

  const save = async () => {
    try {
      onSaved(await profileApi.save({ birthDate, activity, heightCm: num(height), weeklyLossKg: num(loss), handCm: num(hand) }));
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Ich-Config</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="Geburtsdatum"
            type="date"
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Größe (cm)"
            value={height}
            onChange={(e) => setHeight(e.target.value)}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField select label="Aktivitätslevel" value={activity} onChange={(e) => setActivity(e.target.value as ActivityLevel)}>
            {Object.entries(ACTIVITY_LABELS).map(([k, label]) => (
              <MenuItem key={k} value={k}>{label}</MenuItem>
            ))}
          </TextField>
          <TextField
            label="Abnehmziel (kg pro Woche)"
            value={loss}
            onChange={(e) => setLoss(e.target.value)}
            helperText="0 = keins, 0,25 = wenig, 0,5 = moderat, 1 = viel"
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField
            label="Handlänge (cm)"
            value={hand}
            onChange={(e) => setHand(e.target.value)}
            helperText="Von der Spitze des Mittelfingers bis zum Handgelenk; dient als Größenreferenz bei Tellerfotos"
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" onClick={save} disabled={!valid}>Speichern</Button>
      </DialogActions>
    </Dialog>
  );
}
