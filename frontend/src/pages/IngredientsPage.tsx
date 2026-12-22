import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Snackbar,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { errorMessage, ingredientsApi, mealsApi } from '../api/client';
import { toDateString } from '../dates';
import type { BarcodeProduct, Ingredient, IngredientAccuracy, IngredientKind, NutrientsPer100g } from '../types';
import BarcodeScanDialog from '../components/BarcodeScanDialog';
import BarcodeConfirmDialog from '../components/BarcodeConfirmDialog';
import IngredientPickerDialog from '../components/IngredientPickerDialog';

const FIELDS = [
  ['caloriesPer100g', 'kcal'],
  ['fatPer100g', 'Fett (g)'],
  ['carbsPer100g', 'Kohlenhydrate (g)'],
  ['proteinPer100g', 'Eiweiß (g)'],
  ['saltPer100g', 'Salz (g)'],
] as const;

type Field = (typeof FIELDS)[number][0];

const SOURCE_LABEL: Record<Ingredient['source'], string> = {
  openfoodfacts: 'Open Food Facts',
  usda: 'USDA',
  web: 'Online',
  manual: 'manuell',
};

const KIND_LABEL: Record<IngredientKind, string> = { ingredient: 'Zutat', dish: 'Gericht' };
const ACCURACY_LABEL: Record<IngredientAccuracy, string> = { precise: 'Präzise', estimated: 'Geschätzt' };

function Tags({ i }: { i: Ingredient }) {
  return (
    <Stack direction="row" spacing={0.5} component="span" sx={{ display: 'inline-flex', mr: 1, verticalAlign: 'middle' }}>
      <Chip size="small" label={KIND_LABEL[i.kind]} color={i.kind === 'dish' ? 'secondary' : 'default'} />
      <Chip size="small" variant="outlined" label={ACCURACY_LABEL[i.accuracy]} color={i.accuracy === 'estimated' ? 'warning' : 'success'} />
    </Stack>
  );
}

function EditDialog({ ingredient, onClose, onChanged }: {
  ingredient: Ingredient;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState(ingredient.name);
  const [kind, setKind] = useState<IngredientKind>(ingredient.kind);
  const [accuracy, setAccuracy] = useState<IngredientAccuracy>(ingredient.accuracy);
  const [nutritionState, setNutritionState] = useState<'raw' | 'cooked'>(ingredient.nutritionState);
  const [values, setValues] = useState<Record<Field, string>>(
    Object.fromEntries(FIELDS.map(([k]) => [k, String(ingredient[k])])) as Record<Field, string>
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nums = Object.fromEntries(
    FIELDS.map(([k]) => [k, Number(values[k].replace(',', '.'))])
  ) as Record<Field, number>;
  const valid = name.trim() !== '' && FIELDS.every(([k]) => values[k].trim() !== '' && nums[k] >= 0);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Aktion fehlgeschlagen.'));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Zutat bearbeiten</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="caption" color="text.secondary">
            Quelle: {SOURCE_LABEL[ingredient.source]}. Bereits gespeicherte Mahlzeiten behalten ihre
            Werte, Änderungen gelten für neue Einträge.
          </Typography>
          <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Stack direction="row" spacing={1}>
            <TextField select size="small" label="Art" value={kind} onChange={(e) => setKind(e.target.value as IngredientKind)} fullWidth>
              {Object.entries(KIND_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="Genauigkeit" value={accuracy} onChange={(e) => setAccuracy(e.target.value as IngredientAccuracy)} fullWidth>
              {Object.entries(ACCURACY_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
            </TextField>
          </Stack>
          <TextField select size="small" label="Werte beziehen sich auf" value={nutritionState} onChange={(e) => setNutritionState(e.target.value as 'raw' | 'cooked')} helperText="Für Umrechnung gekocht/ungekocht (z. B. Nudeln)" fullWidth>
            <MenuItem value="raw">ungekocht / roh (wie auf der Packung)</MenuItem>
            <MenuItem value="cooked">gekocht / zubereitet</MenuItem>
          </TextField>
          <Typography variant="body2" color="text.secondary">Werte je 100 g:</Typography>
          {FIELDS.map(([k, label]) => (
            <TextField
              key={k}
              size="small"
              label={label}
              value={values[k]}
              onChange={(e) => setValues({ ...values, [k]: e.target.value })}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          color="error"
          disabled={busy}
          onClick={() => window.confirm(`„${ingredient.name}“ löschen?`) && run(() => ingredientsApi.remove(ingredient.id))}
          sx={{ mr: 'auto' }}
        >
          Löschen
        </Button>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button
          variant="contained"
          disabled={busy || !valid}
          onClick={() => run(() => ingredientsApi.update(ingredient.id, { name: name.trim(), ...nums, kind, accuracy, nutritionState }))}
        >
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// Captures an already stored ingredient again: same flow as for a new one
// (search, barcode scan, online estimate or manual values); the result
// replaces the stored values under the same name.
function RecaptureFlow({ ingredient, onDone, onClose }: {
  ingredient: { name: string; kind: IngredientKind };
  onDone: () => void;
  onClose: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [product, setProduct] = useState<BarcodeProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const detected = async (barcode: string) => {
    if (busy) return;
    setBusy(true);
    setScanError(null);
    try {
      setProduct(await ingredientsApi.lookup(barcode));
    } catch (err) {
      setScanError(errorMessage(err, 'Barcode konnte nicht aufgelöst werden.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (values: NutrientsPer100g) => {
    if (!product || busy) return;
    setBusy(true);
    setScanError(null);
    try {
      await ingredientsApi.save(ingredient.name, {
        ...values, source: 'openfoodfacts', sourceId: product.barcode, barcode: product.barcode,
        productName: product.name, kind: ingredient.kind,
      });
      onDone();
    } catch (err) {
      setScanError(errorMessage(err, 'Speichern fehlgeschlagen.'));
      setBusy(false);
    }
  };

  if (!scanning) {
    return (
      <IngredientPickerDialog
        ingredientName={ingredient.name}
        kind={ingredient.kind}
        onResolved={onDone}
        onScan={() => setScanning(true)}
        onClose={onClose}
      />
    );
  }
  return product ? (
    <BarcodeConfirmDialog
      product={product}
      ingredientName={ingredient.name}
      busy={busy}
      error={scanError}
      onConfirm={confirm}
      onRescan={() => { setProduct(null); setScanError(null); }}
    />
  ) : (
    <BarcodeScanDialog
      open
      ingredientName={ingredient.name}
      busy={busy}
      error={scanError}
      onDetected={detected}
      onClose={() => setScanning(false)}
    />
  );
}

// Asks for the name (and kind) of an ingredient that is stored without logging it.
function NewIngredientDialog({ onStart, onClose }: {
  onStart: (name: string, kind: IngredientKind) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<IngredientKind>('ingredient');
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Neu speichern</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          <TextField autoFocus size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField select size="small" label="Art" value={kind} onChange={(e) => setKind(e.target.value as IngredientKind)}>
            {Object.entries(KIND_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
          <Typography variant="body2" color="text.secondary">
            Danach suchen, scannen, online schätzen oder manuell eintragen. Es wird nichts für heute eingetragen.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" disabled={!name.trim()} onClick={() => onStart(name.trim(), kind)}>Weiter</Button>
      </DialogActions>
    </Dialog>
  );
}

// Logs an ingredient/dish for today with an amount in grams.
function LogTodayDialog({ ingredient, onClose, onLogged }: {
  ingredient: Ingredient;
  onClose: () => void;
  onLogged: (info: string) => void;
}) {
  const [grams, setGrams] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const g = Number(grams.replace(',', '.'));
  const save = async () => {
    if (busy || !(g > 0)) return;
    setBusy(true);
    setError(null);
    try {
      await mealsApi.create({
        date: toDateString(new Date()),
        text: ingredient.name,
        kind: ingredient.kind === 'dish' ? 'dish' : 'ingredients',
        items: [{ ingredientId: ingredient.id, quantityG: g }],
      });
      onLogged(`Heute eingetragen: ${g} g ${ingredient.name}`);
    } catch (err) {
      setError(errorMessage(err, 'Eintragen fehlgeschlagen.'));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>„{ingredient.name}“ heute eintragen</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            autoFocus
            size="small"
            label="Menge (g)"
            value={grams}
            onChange={(e) => setGrams(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" disabled={busy || !(g > 0)} onClick={save}>Eintragen</Button>
      </DialogActions>
    </Dialog>
  );
}

// Lists the stored ingredients (searchable) so wrong values can be corrected.
export default function IngredientsPage() {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | IngredientKind>('');
  const [accuracyFilter, setAccuracyFilter] = useState<'' | IngredientAccuracy>('');
  const [items, setItems] = useState<Ingredient[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [recapturing, setRecapturing] = useState<Ingredient | null>(null);
  const [creating, setCreating] = useState(false);
  const [newItem, setNewItem] = useState<{ name: string; kind: IngredientKind } | null>(null);
  const [logging, setLogging] = useState<Ingredient | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await ingredientsApi.list(query, kindFilter || undefined, accuracyFilter || undefined));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Zutaten konnten nicht geladen werden.'));
    }
  }, [query, kindFilter, accuracyFilter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        <Button variant="outlined" onClick={() => setCreating(true)}>Neue Zutat / Gericht speichern</Button>
        <TextField size="small" label="Zutat suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Stack direction="row" spacing={1}>
          <TextField select size="small" label="Art" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as '' | IngredientKind)} fullWidth>
            <MenuItem value="">Alle</MenuItem>
            {Object.entries(KIND_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Genauigkeit" value={accuracyFilter} onChange={(e) => setAccuracyFilter(e.target.value as '' | IngredientAccuracy)} fullWidth>
            <MenuItem value="">Alle</MenuItem>
            {Object.entries(ACCURACY_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
        </Stack>
        {items.length === 0 && <Typography color="text.secondary">Keine Zutaten gefunden.</Typography>}
        <List dense disablePadding>
          {items.map((i) => (
            <Box key={i.id} sx={{ borderBottom: 1, borderColor: 'divider', pb: 0.5 }}>
              <ListItemButton onClick={() => setEditing(i)}>
                <ListItemText
                  primary={<><Tags i={i} />{i.name}</>}
                  secondary={`${i.caloriesPer100g} kcal · ${i.fatPer100g} g Fett · ${i.carbsPer100g} g KH · ${i.proteinPer100g} g Eiweiß · ${i.saltPer100g} g Salz je 100 g · ${SOURCE_LABEL[i.source]}`}
                />
              </ListItemButton>
              <Button size="small" onClick={() => setRecapturing(i)} sx={{ ml: 1 }}>
                Neu erfassen
              </Button>
              <Button size="small" onClick={() => setLogging(i)}>
                Heute eintragen
              </Button>
            </Box>
          ))}
        </List>
      </Stack>
      {creating && (
        <NewIngredientDialog
          onClose={() => setCreating(false)}
          onStart={(name, kind) => {
            setCreating(false);
            setNewItem({ name, kind });
          }}
        />
      )}
      {newItem && (
        <RecaptureFlow
          key={`${newItem.kind}:${newItem.name}`}
          ingredient={newItem}
          onClose={() => setNewItem(null)}
          onDone={() => {
            setInfo(`Gespeichert: ${newItem.name}`);
            setNewItem(null);
            load();
          }}
        />
      )}
      {logging && (
        <LogTodayDialog
          ingredient={logging}
          onClose={() => setLogging(null)}
          onLogged={(msg) => {
            setLogging(null);
            setInfo(msg);
          }}
        />
      )}
      <Snackbar open={!!info} autoHideDuration={4000} onClose={() => setInfo(null)}>
        <Alert severity="success" variant="filled" onClose={() => setInfo(null)}>{info}</Alert>
      </Snackbar>
      {recapturing && (
        <RecaptureFlow
          key={recapturing.id}
          ingredient={recapturing}
          onClose={() => setRecapturing(null)}
          onDone={() => {
            setRecapturing(null);
            load();
          }}
        />
      )}
      {editing && (
        <EditDialog
          key={editing.id}
          ingredient={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </Box>
  );
}
