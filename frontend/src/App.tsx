import { useEffect, useState } from 'react';
import {
  AppBar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  CssBaseline,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  ThemeProvider,
  Toolbar,
  Typography,
} from '@mui/material';
import TodayIcon from '@mui/icons-material/Today';
import DateRangeIcon from '@mui/icons-material/DateRange';
import KitchenIcon from '@mui/icons-material/Kitchen';
import PersonIcon from '@mui/icons-material/Person';
import SettingsIcon from '@mui/icons-material/Settings';
import theme from './theme';
import { profileApi, setCurrentUserId, targetsApi, usersApi } from './api/client';
import { toDateString } from './dates';
import type { AppUser, Profile, Targets } from './types';
import DayPage from './pages/DayPage';
import PeriodPage from './pages/PeriodPage';
import IngredientsPage from './pages/IngredientsPage';
import ProfilePage from './pages/ProfilePage';
import ProfileConfigDialog from './components/ProfileConfigDialog';
import UsersDialog from './components/UsersDialog';
import TargetsDialog from './components/TargetsDialog';
import OffConfigDialog from './components/OffConfigDialog';
import OllamaConfigDialog from './components/OllamaConfigDialog';
import OllamaStatusBanner from './components/OllamaStatusBanner';

const DEFAULT_TARGETS: Targets = {
  min: { calories: 1600, saltG: 4.8, proteinG: 64, fatG: 56, carbsG: 200 },
  ideal: { calories: 2000, saltG: 6, proteinG: 80, fatG: 70, carbsG: 250 },
  max: { calories: 2400, saltG: 7.2, proteinG: 96, fatG: 84, carbsG: 300 },
};

export default function App() {
  const [tab, setTab] = useState<'day' | 'period' | 'ingredients' | 'me'>('day');
  const [date, setDate] = useState(toDateString(new Date()));
  const [targets, setTargets] = useState<Targets>(DEFAULT_TARGETS);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [userId, setUserId] = useState('');
  const [usersOpen, setUsersOpen] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [ollamaOpen, setOllamaOpen] = useState(false);
  const [ollamaRefresh, setOllamaRefresh] = useState(0);

  useEffect(() => {
    usersApi.list().then((r) => {
      setUsers(r.users);
      setUserId(r.currentId);
      setCurrentUserId(r.currentId);
    }).catch(() => {});
    targetsApi.get().then(setTargets);
    profileApi.get().then(setProfile).catch(() => {});
  }, []);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBar position="sticky" color="primary">
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>Kalorien</Typography>
          <IconButton color="inherit" aria-label="Einstellungen" onClick={(e) => setMenuAnchor(e.currentTarget)}>
            <SettingsIcon />
          </IconButton>
          <Menu anchorEl={menuAnchor} open={!!menuAnchor} onClose={() => setMenuAnchor(null)}>
            <MenuItem onClick={() => { setMenuAnchor(null); setUsersOpen(true); }}>
              Nutzer: {users.find((u) => u.id === userId)?.name ?? '…'}
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); setTargetsOpen(true); }}>
              Soll-Mengen
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); setProfileOpen(true); }}>
              Ich-Config
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); setOffOpen(true); }}>
              Open Food Facts Zugang
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); setOllamaOpen(true); }}>
              Ollama (URL, PC-Start)
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Box sx={{ pb: 10, maxWidth: 720, mx: 'auto' }}>
        <OllamaStatusBanner refreshKey={ollamaRefresh} />
        {tab === 'day' ? (
          <DayPage date={date} onDateChange={setDate} targets={targets} />
        ) : tab === 'period' ? (
          <PeriodPage />
        ) : tab === 'ingredients' ? (
          <IngredientsPage />
        ) : (
          <ProfilePage profile={profile} onWeightChanged={() => profileApi.get().then(setProfile)} onTargetsChanged={setTargets} />
        )}
      </Box>

      <Paper sx={{ position: 'fixed', bottom: 0, left: 0, right: 0 }} elevation={3}>
        <BottomNavigation showLabels value={tab} onChange={(_, v) => setTab(v)}>
          <BottomNavigationAction label="Tag" value="day" icon={<TodayIcon />} />
          <BottomNavigationAction label="Nährstoffe" value="period" icon={<DateRangeIcon />} />
          <BottomNavigationAction label="Zutaten" value="ingredients" icon={<KitchenIcon />} />
          <BottomNavigationAction label="Ich" value="me" icon={<PersonIcon />} />
        </BottomNavigation>
      </Paper>

      <TargetsDialog
        open={targetsOpen}
        targets={targets}
        onClose={() => setTargetsOpen(false)}
        onSaved={setTargets}
      />
      <ProfileConfigDialog
        open={profileOpen}
        profile={profile}
        onClose={() => setProfileOpen(false)}
        onSaved={setProfile}
      />
      <UsersDialog open={usersOpen} onClose={() => setUsersOpen(false)} />
      <OffConfigDialog open={offOpen} onClose={() => setOffOpen(false)} />
      <OllamaConfigDialog open={ollamaOpen} onClose={() => setOllamaOpen(false)} onSaved={() => setOllamaRefresh((n) => n + 1)} />
    </ThemeProvider>
  );
}
