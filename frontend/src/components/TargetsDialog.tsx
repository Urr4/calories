import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Typography,
  Alert,
  Box,
} from '@mui/material';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { errorMessage, targetsApi } from '../api/client';
import type { TargetAmounts, TargetHistoryEntry, Targets } from '../types';

interface Props {
  open: boolean;
  targets: Targets;
  onClose: () => void;
  onSaved: (targets: Targets) => void;
}

const FIELDS: { key: keyof TargetAmounts; label: string }[] = [
  { key: 'calories', label: 'Kalorien (kcal)' },
  { key: 'fatG', label: 'Fett (g)' },
  { key: 'carbsG', label: 'Kohlenhydrate (g)' },
  { key: 'proteinG', label: 'Eiweiß (g)' },
  { key: 'saltG', label: 'Salz (g)' },
];

const LEVELS = [
  { key: 'min', label: 'Min' },
  { key: 'ideal', label: 'Ideal' },
  { key: 'max', label: 'Max' },
] as const;

type Form = Record<(typeof LEVELS)[number]['key'], Record<keyof TargetAmounts, string>>;

const toForm = (t: Targets): Form => {
  const conv = (a: TargetAmounts) =>
    Object.fromEntries(FIELDS.map(({ key }) => [key, String(a[key])])) as Record<keyof TargetAmounts, string>;
  return { min: conv(t.min), ideal: conv(t.ideal), max: conv(t.max) };
};

const num = (s: string) => Number(s.replace(',', '.'));

export default function TargetsDialog({ open, targets, onClose, onSaved }: Props) {
  const [values, setValues] = useState<Form>(toForm(targets));
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<TargetHistoryEntry[]>([]);

  useEffect(() => {
    if (open) {
      setValues(toForm(targets));
      setError(null);
      targetsApi.history().then(setHistory).catch(() => {});
    }
  }, [open, targets]);

  const parsed = Object.fromEntries(
    LEVELS.map(({ key: level }) => [
      level,
      Object.fromEntries(FIELDS.map(({ key }) => [key, num(values[level][key])])),
    ])
  ) as unknown as Targets;

  const rowValid = (key: keyof TargetAmounts) => {
    const { min, ideal, max } = { min: parsed.min[key], ideal: parsed.ideal[key], max: parsed.max[key] };
    return [min, ideal, max].every(Number.isFinite) && min >= 0 && ideal > 0 && min <= ideal && ideal <= max;
  };
  const valid = FIELDS.every(({ key }) => rowValid(key));

  const save = async () => {
    try {
      onSaved(await targetsApi.save(parsed));
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Tägliche Soll-Mengen</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Min und Max begrenzen den gewünschten Bereich, Ideal ist der Zielwert. Es muss Min ≤ Ideal ≤ Max gelten.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.5 }}>
          {LEVELS.map(({ key, label }) => (
            <Typography key={key} variant="subtitle2" sx={{ textAlign: 'center' }}>
              {label}
            </Typography>
          ))}
          {FIELDS.map(({ key: field, label: fieldLabel }) =>
            LEVELS.map(({ key: level, label }) => (
              <TextField
                key={`${field}-${level}`}
                size="small"
                label={`${label} ${fieldLabel}`}
                value={values[level][field]}
                onChange={(e) => setValues({ ...values, [level]: { ...values[level], [field]: e.target.value } })}
                error={!rowValid(field)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
            ))
          )}
        </Box>
        <Typography variant="subtitle1" sx={{ mt: 3, mb: 1 }}>Verlauf der Soll-Mengen</Typography>
        {history.length < 2 && (
          <Typography variant="body2" color="text.secondary">Der Verlauf erscheint, sobald die Soll-Mengen mehrfach geändert wurden.</Typography>
        )}
        {FIELDS.map(({ key, label }) => {
          const data = history.map((h) => ({ label: `${h.date.slice(8, 10)}.${h.date.slice(5, 7)}.`, min: h.targets.min[key], ideal: h.targets.ideal[key], max: h.targets.max[key] }));
          return (
            <Box key={key} sx={{ mb: 2 }}>
              <Typography variant="caption">{label}</Typography>
              <Box sx={{ height: 140 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data} margin={{ top: 4, right: 12, bottom: 0, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis domain={['auto', 'auto']} />
                    <Tooltip />
                    <Line type="stepAfter" dataKey="max" name="Max" stroke="#ed6c02" dot={false} isAnimationActive={false} />
                    <Line type="stepAfter" dataKey="ideal" name="Ideal" stroke="#1976d2" strokeWidth={2} dot isAnimationActive={false} />
                    <Line type="stepAfter" dataKey="min" name="Min" stroke="#9e9e9e" dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </Box>
            </Box>
          );
        })}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" onClick={save} disabled={!valid}>
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}
