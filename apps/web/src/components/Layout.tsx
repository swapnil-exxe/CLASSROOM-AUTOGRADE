import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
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
  GraduationCap,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { Button } from './ui/button';
import { cn, apiFetch } from '@/lib/api';

const navItems = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/courses', label: 'Courses', icon: BookOpen },
  { to: '/assignments', label: 'Assignments', icon: FileCheck2 },
  { to: '/quizzes', label: 'Quizzes', icon: ClipboardList },
  { to: '/students', label: 'Students', icon: Users },
  { to: '/emails', label: 'Email History', icon: Mail },
  { to: '/grading-history', label: 'Grading History', icon: History },
  { to: '/automation', label: 'Automation', icon: Bot },
  { to: '/connections', label: 'Google Connections', icon: Link2 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({
  user,
  onLogout,
}: {
  user: { name: string; email: string; picture?: string };
  onLogout: () => void;
}) {
  const location = useLocation();
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    localStorage.setItem('sidebarCollapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    onLogout();
  };

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card z-30',
          collapsed ? 'lg:w-[72px]' : 'lg:w-64'
        )}
      >
        <div className="flex items-center justify-between h-16 px-4 border-b border-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-primary flex items-center justify-center text-primary-foreground shrink-0 shadow-sm">
              <GraduationCap className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight truncate">Classroom AutoGrade</div>
                <div className="text-[11px] text-muted-foreground truncate">Workspace Automation</div>
              </div>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="px-1.5"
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
                  'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-[background-color,color,transform] duration-100 ease-out active:scale-[0.98]',
                  collapsed && 'justify-center px-2',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-border space-y-2.5">
          {!collapsed && (
            <div className="flex items-center gap-2.5 px-1">
              <div className="h-8 w-8 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-bold shrink-0">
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
              onClick={() => setDark(!dark)}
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

      {/* Main Content Area */}
      <div className={cn('flex-1 flex flex-col min-w-0', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        {/* Translucent Mobile Header (Apple-style floating chrome) */}
        <header className="lg:hidden h-14 border-b border-border translucent-chrome px-4 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-2 font-bold text-sm">
            <div className="h-7 w-7 rounded-lg bg-primary flex items-center justify-center text-primary-foreground">
              <GraduationCap className="h-4 w-4" />
            </div>
            Classroom AutoGrade
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setDark(!dark)} aria-label="Toggle theme">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Open menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </header>

        {/* Gesture-driven Interruptible Mobile Drawer (transform + opacity only) */}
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
                <div className="flex items-center justify-between h-14 px-4 border-b border-border">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <GraduationCap className="h-5 w-5 text-primary" />
                    Classroom AutoGrade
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
                            ? 'bg-primary text-primary-foreground shadow-sm'
                            : 'text-foreground hover:bg-accent'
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

        {/* Smooth Page Transition (compositor-only opacity + translateY) */}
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
