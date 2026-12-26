import React, { useState, useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  BookOpen,
  FileCheck2,
  ClipboardList,
  Users,
  Mail,
  History,
  Bot,
  Link2,
  Settings,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Bell,
  ChevronRight,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  CalendarRange,
} from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { cn, apiFetch } from '@/lib/api';
import { useSyncEvents } from '@/hooks/useSyncEvents';

const navItems = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/courses', label: 'Courses', icon: BookOpen },
  { to: '/assignments', label: 'Assignments', icon: FileCheck2 },
  { to: '/quizzes', label: 'Quizzes', icon: ClipboardList },
  { to: '/students', label: 'Students', icon: Users },
  { to: '/monthly-reports', label: 'Monthly Reports', icon: CalendarRange },
  { to: '/emails', label: 'Email History', icon: Mail },
  { to: '/grading-history', label: 'Grading History', icon: History },
  { to: '/automation', label: 'Automation', icon: Bot },
  { to: '/connections', label: 'Google Connections', icon: Link2 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function getPageTitle(pathname: string): string {
  if (pathname === '/') return 'Overview';
  if (pathname.startsWith('/students/')) return 'Student Profile';
  const match = navItems.find((n) => n.to !== '/' && pathname.startsWith(n.to));
  return match?.label ?? 'Dashboard';
}

interface SearchResults {
  students: Array<{ _id: string; fullName: string; email?: string }>;
  coursework: Array<{ _id: string; title: string; kind: string; maxPoints: number }>;
  courses: Array<{ _id: string; name: string }>;
}

interface NotificationItem {
  id: string;
  kind: 'GRADING' | 'EMAIL';
  title: string;
  subtitle: string;
  timestamp: string;
}

interface SyncStatusResponse {
  accounts: Array<{
    accountRole: string;
    status: 'IDLE' | 'SYNCING' | 'UP_TO_DATE' | 'DELAYED' | 'CONNECTION_EXPIRED' | 'FAILED';
    currentResource?: string;
    lastSuccessfulSyncAt?: string;
    lastError?: string;
  }>;
  connections: Array<{
    accountRole: string;
    serviceRole: string;
    googleAccountEmail: string;
    health: string;
  }>;
  queue: {
    driver: string;
    pendingJobs: number;
  };
}

export function Layout({
  user,
  onLogout,
}: {
  user: { name: string; email: string; picture?: string; themePreference?: 'light' | 'dark' };
  onLogout: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  useSyncEvents();

  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return user.themePreference === 'dark';
  });
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const topNavRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    apiFetch('/api/auth/theme', {
      method: 'PATCH',
      body: JSON.stringify({ theme: next ? 'dark' : 'light' }),
    }).catch(() => {});
  };

  useEffect(() => {
    localStorage.setItem('sidebarCollapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
    setNotifOpen(false);
    setSyncOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (topNavRef.current && !topNavRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
        setNotifOpen(false);
        setSyncOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const { data: searchResults } = useQuery({
    queryKey: ['global-search', debouncedSearch],
    queryFn: () => apiFetch<SearchResults>(`/api/search?q=${encodeURIComponent(debouncedSearch)}`),
    enabled: debouncedSearch.length >= 2,
  });

  const { data: syncStatus } = useQuery({
    queryKey: ['sync-status'],
    queryFn: () => apiFetch<SyncStatusResponse>('/api/sync/status'),
    refetchInterval: 30_000,
  });

  const retrySyncMutation = useMutation({
    mutationFn: () => apiFetch('/api/automation/sync', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sync-status'] }),
  });

  const { data: overviewData } = useQuery({
    queryKey: ['overview'],
    queryFn: () =>
      apiFetch<{ notifications?: NotificationItem[] }>('/api/overview'),
  });

  const notifications = overviewData?.notifications ?? [];
  const pageTitle = getPageTitle(location.pathname);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    onLogout();
  };

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 border-r border-border/70 bg-card z-30',
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        )}
      >
        <div
          className={cn(
            'flex items-center border-b border-border/60',
            collapsed ? 'flex-col justify-center gap-1.5 py-3 px-2' : 'justify-between h-16 px-4'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 aspect-square shrink-0 rounded-xl overflow-hidden bg-white border border-border shadow-sm flex items-center justify-center">
              <img
                src="/logo.jpg"
                alt="Classroom AutoGrade"
                className="h-full w-full object-cover scale-[1.38]"
              />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight truncate">AutoGrade.</div>
                <div className="text-[11px] text-muted-foreground truncate">Classroom Suite</div>
              </div>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="px-1.5 shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Primary navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-[background-color,color,transform] duration-100 ease-out active:scale-[0.98]',
                  collapsed && 'justify-center px-2',
                  isActive
                    ? 'bg-[#181A1A] text-white dark:bg-[#AF6EFF] dark:text-[#181A1A] shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-border/60 space-y-2.5">
          {!collapsed && (
            <div className="flex items-center gap-2.5 px-1.5 py-1">
              <div className="h-8 w-8 rounded-full bg-[#AF6EFF]/20 text-[#6D28D9] dark:text-[#D8B4FE] flex items-center justify-center text-xs font-bold shrink-0">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate">{user.name}</p>
                <p className="text-[11px] text-muted-foreground truncate">{user.email}</p>
              </div>
            </div>
          )}
          <div className={cn('flex items-center gap-1.5', collapsed && 'flex-col')}>
            <Button
              variant="outline"
              size="sm"
              className={collapsed ? 'w-full px-0' : 'flex-1'}
              onClick={toggleTheme}
              aria-label="Toggle theme"
            >
              {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {!collapsed && (dark ? 'Light' : 'Dark')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className={cn('flex-1 flex flex-col min-w-0', collapsed ? 'lg:pl-[76px]' : 'lg:pl-64')}>
        {/* Top Navigation Bar (Desktop & Mobile) */}
        <header
          ref={topNavRef}
          className="h-16 border-b border-border/60 translucent-chrome px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sticky top-0 z-30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              className="lg:hidden px-1.5"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Open menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>

            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span>Classroom AutoGrade</span>
                <ChevronRight className="h-3 w-3" />
                <span className="text-foreground font-medium">{pageTitle}</span>
              </div>
              <div className="text-sm sm:text-base font-bold tracking-tight truncate">
                {pageTitle}
              </div>
            </div>
          </div>

          {/* Right Controls: Sync Status + Global Search + Notifications + User Avatar */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Unobtrusive Sync Status Pill */}
            <div className="relative">
              {(() => {
                const accounts = syncStatus?.accounts ?? [];
                const isSyncing = accounts.some((a) => a.status === 'SYNCING');
                const activeResource = accounts.find((a) => a.status === 'SYNCING')?.currentResource;
                const hasExpired = accounts.some((a) => a.status === 'CONNECTION_EXPIRED');
                const hasFailed = accounts.some((a) => a.status === 'FAILED');
                const lastSuccess = accounts
                  .map((a) => a.lastSuccessfulSyncAt)
                  .filter(Boolean)
                  .sort()
                  .pop();

                const label = isSyncing
                  ? activeResource
                    ? `Syncing ${activeResource}...`
                    : 'Syncing...'
                  : hasExpired
                    ? 'Connection expired'
                    : hasFailed
                      ? 'Sync failed'
                      : lastSuccess
                        ? 'All data up to date'
                        : 'Ready';

                return (
                  <button
                    type="button"
                    onClick={() => {
                      setSyncOpen(!syncOpen);
                      setNotifOpen(false);
                      setProfileOpen(false);
                    }}
                    className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-muted transition-colors active:scale-[0.97]"
                  >
                    {isSyncing ? (
                      <RefreshCw className="h-3 w-3 animate-spin text-[#AF6EFF]" />
                    ) : hasExpired || hasFailed ? (
                      <AlertTriangle className="h-3 w-3 text-amber-500" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    )}
                    <span>{label}</span>
                  </button>
                );
              })()}

              <AnimatePresence>
                {syncOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ type: 'spring', bounce: 0, duration: 0.2 }}
                    className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-card shadow-xl p-3.5 z-50 text-xs space-y-3"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-border">
                      <span className="font-semibold">Synchronization Status</span>
                      <span className="text-[11px] text-muted-foreground">
                        {syncStatus?.queue?.pendingJobs ?? 0} pending jobs
                      </span>
                    </div>

                    {(syncStatus?.accounts ?? []).length === 0 ? (
                      <div className="text-muted-foreground py-2">
                        No Classroom accounts synced yet.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {(syncStatus?.accounts ?? []).map((acc) => (
                          <div key={acc.accountRole} className="rounded-xl bg-muted/40 p-2.5 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">{acc.accountRole}</span>
                              <Badge
                                variant={
                                  acc.status === 'UP_TO_DATE'
                                    ? 'success'
                                    : acc.status === 'SYNCING'
                                      ? 'default'
                                      : 'warning'
                                }
                              >
                                {acc.status}
                              </Badge>
                            </div>
                            {acc.currentResource && (
                              <div className="text-[11px] text-muted-foreground">
                                Syncing: {acc.currentResource}
                              </div>
                            )}
                            {acc.lastSuccessfulSyncAt && (
                              <div className="text-[11px] text-muted-foreground">
                                Last success: {new Date(acc.lastSuccessfulSyncAt).toLocaleString()}
                              </div>
                            )}
                            {acc.lastError && (
                              <div className="text-[11px] text-destructive truncate">
                                {acc.lastError}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      disabled={retrySyncMutation.isPending}
                      onClick={() => retrySyncMutation.mutate()}
                    >
                      <RefreshCw className={`h-3 w-3 ${retrySyncMutation.isPending ? 'animate-spin' : ''}`} />
                      Sync Now
                    </Button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Global Search */}
            <div className="relative hidden sm:block w-56 md:w-72">
              <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                placeholder="Search students, assignments..."
                aria-label="Global search"
                className="w-full h-9 rounded-xl border border-border bg-card pl-9 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                value={searchTerm}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSearchOpen(true);
                }}
              />

              <AnimatePresence>
                {searchOpen && searchTerm.trim().length >= 2 && searchResults && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ type: 'spring', bounce: 0, duration: 0.2 }}
                    className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-card shadow-xl p-2 z-50 space-y-2"
                  >
                    {searchResults.students.length === 0 &&
                    searchResults.coursework.length === 0 &&
                    searchResults.courses.length === 0 ? (
                      <div className="p-3 text-xs text-muted-foreground text-center">
                        No matches for &ldquo;{searchTerm}&rdquo;
                      </div>
                    ) : (
                      <>
                        {searchResults.students.length > 0 && (
                          <div>
                            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Students
                            </div>
                            {searchResults.students.map((st) => (
                              <button
                                key={st._id}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-muted text-xs flex items-center justify-between"
                                onClick={() => {
                                  setSearchOpen(false);
                                  setSearchTerm('');
                                  navigate(`/students/${st._id}`);
                                }}
                              >
                                <span className="font-medium truncate">{st.fullName}</span>
                                <span className="text-[11px] text-muted-foreground truncate ml-2">
                                  {st.email}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.coursework.length > 0 && (
                          <div>
                            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Assignments &amp; Quizzes
                            </div>
                            {searchResults.coursework.map((cw) => (
                              <button
                                key={cw._id}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-muted text-xs flex items-center justify-between"
                                onClick={() => {
                                  setSearchOpen(false);
                                  setSearchTerm('');
                                  navigate(cw.kind === 'ASSIGNMENT' ? '/assignments' : '/quizzes');
                                }}
                              >
                                <span className="font-medium truncate">{cw.title}</span>
                                <span className="text-[11px] text-muted-foreground ml-2">
                                  {cw.maxPoints} pts
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Notifications Popover */}
            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                className="h-9 w-9 p-0 rounded-full relative"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  setProfileOpen(false);
                }}
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#AF6EFF]" />
                )}
              </Button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ type: 'spring', bounce: 0, duration: 0.2 }}
                    className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-card shadow-xl p-3 z-50"
                  >
                    <div className="text-xs font-semibold pb-2 border-b border-border flex items-center justify-between">
                      <span>Recent Activity</span>
                      <span className="text-[11px] text-muted-foreground">
                        {notifications.length} events
                      </span>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-border/60">
                      {notifications.length === 0 ? (
                        <div className="py-6 text-center text-xs text-muted-foreground">
                          No recent grading or email events yet.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className="py-2.5 text-xs space-y-0.5">
                            <div className="font-medium truncate">{n.title}</div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {n.subtitle}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Profile Avatar Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(!profileOpen);
                  setNotifOpen(false);
                }}
                aria-label="User profile menu"
                className="flex items-center gap-2 rounded-full border border-border bg-card pl-1 pr-2.5 py-1 hover:bg-muted transition-colors active:scale-[0.97]"
              >
                <div className="h-7 w-7 rounded-full bg-[#181A1A] dark:bg-[#AF6EFF] text-white dark:text-[#181A1A] flex items-center justify-center text-[11px] font-bold">
                  {user.name.slice(0, 2).toUpperCase()}
                </div>
                <span className="hidden md:inline text-xs font-medium max-w-[110px] truncate">
                  {user.name}
                </span>
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ type: 'spring', bounce: 0, duration: 0.2 }}
                    className="absolute right-0 mt-2 w-56 rounded-2xl border border-border bg-card shadow-xl p-2 z-50 text-xs space-y-1"
                  >
                    <div className="px-2.5 py-2 border-b border-border">
                      <div className="font-semibold truncate">{user.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{user.email}</div>
                    </div>
                    <button
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-muted flex items-center gap-2"
                      onClick={toggleTheme}
                    >
                      {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                      Switch to {dark ? 'Light' : 'Dark'} Mode
                    </button>
                    <button
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-muted flex items-center gap-2"
                      onClick={() => navigate('/connections')}
                    >
                      <Link2 className="h-3.5 w-3.5" /> Google Connections
                    </button>
                    <button
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-destructive/10 text-destructive flex items-center gap-2"
                      onClick={handleLogout}
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign out
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Gesture-driven Interruptible Mobile Drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <div className="lg:hidden fixed inset-0 z-50 flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 bg-black/50"
                onClick={() => setMobileOpen(false)}
              />
              <motion.aside
                initial={{ x: -288 }}
                animate={{ x: 0 }}
                exit={{ x: -288 }}
                transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
                drag="x"
                dragConstraints={{ left: -288, right: 0 }}
                dragElastic={0.08}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -90 || info.velocity.x < -300) {
                    setMobileOpen(false);
                  }
                }}
                className="relative z-10 w-72 max-w-[82vw] h-full bg-card border-r border-border flex flex-col shadow-2xl touch-pan-y"
              >
                <div className="flex items-center justify-between h-16 px-4 border-b border-border">
                  <div className="flex items-center gap-2.5 font-bold text-sm">
                    <div className="h-8 w-8 aspect-square shrink-0 rounded-lg overflow-hidden bg-white border border-border flex items-center justify-center">
                      <img
                        src="/logo.jpg"
                        alt="Classroom AutoGrade"
                        className="h-full w-full object-cover scale-[1.38]"
                      />
                    </div>
                    AutoGrade.
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                <nav className="flex-1 overflow-y-auto p-3 space-y-1">
                  {navItems.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium active:scale-[0.98] transition-[background-color,transform] duration-100',
                          isActive
                            ? 'bg-[#181A1A] text-white dark:bg-[#AF6EFF] dark:text-[#181A1A] shadow-sm'
                            : 'text-foreground hover:bg-muted'
                        )
                      }
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </NavLink>
                  ))}
                </nav>

                <div className="p-4 border-t border-border space-y-3">
                  <div className="text-xs">
                    <div className="font-semibold truncate">{user.name}</div>
                    <div className="text-muted-foreground truncate">{user.email}</div>
                  </div>
                  <Button variant="outline" className="w-full" onClick={handleLogout}>
                    <LogOut className="h-4 w-4" /> Sign out
                  </Button>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Smooth Page Transition */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', bounce: 0, duration: 0.22 }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
