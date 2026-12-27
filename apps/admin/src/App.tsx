import type { UserView } from '@hm/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router';
import { call, useAction, useGet, whenLoggedOut } from './api';
import { AssistedPage } from './pages/AssistedPage';
import { AuditPage } from './pages/AuditPage';
import { CategoriesPage, ProductsPage } from './pages/CataloguePages';
import { ComplaintPage, ComplaintsPage } from './pages/ComplaintPages';
import { DashboardPage } from './pages/DashboardPage';
import { DeliveriesPage } from './pages/DeliveriesPage';
import { LoginPage } from './pages/LoginPage';
import { PaymentsPage, RefundsPage } from './pages/MoneyPages';
import { OrderPage, OrdersPage, PartPage } from './pages/OrderPages';
import { PeoplePage } from './pages/PeoplePage';
import { ReportsPage } from './pages/ReportsPage';
import { ReviewsPage } from './pages/ReviewsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SupplierPage, SuppliersPage } from './pages/SupplierPages';
import { Button, Page } from './ui';

interface Entry {
  path: string;
  title: string;
  page: ReactNode;
  /** Support staff may not open it. The server checks the same. */
  adminOnly?: boolean;
}
const ENTRIES: readonly Entry[] = [
  { path: '/', title: 'Dashboard', page: <DashboardPage /> },
  { path: '/suppliers', title: 'Suppliers', page: <SuppliersPage /> },
  { path: '/orders', title: 'Orders', page: <OrdersPage /> },
  { path: '/deliveries', title: 'Deliveries', page: <DeliveriesPage /> },
  { path: '/payments', title: 'Payments', page: <PaymentsPage /> },
  { path: '/refunds', title: 'Refunds', page: <RefundsPage /> },
  { path: '/complaints', title: 'Complaints', page: <ComplaintsPage /> },
  { path: '/phone-order', title: 'Phone order', page: <AssistedPage /> },
  { path: '/people', title: 'People', page: <PeoplePage /> },
  { path: '/products', title: 'Products', page: <ProductsPage />, adminOnly: true },
  { path: '/categories', title: 'Categories', page: <CategoriesPage />, adminOnly: true },
  { path: '/reviews', title: 'Reviews', page: <ReviewsPage />, adminOnly: true },
  { path: '/reports', title: 'Reports', page: <ReportsPage />, adminOnly: true },
  { path: '/settings', title: 'Settings', page: <SettingsPage />, adminOnly: true },
  { path: '/audit', title: 'Audit log', page: <AuditPage />, adminOnly: true },
];

export const useMe = () => useGet<UserView>('/me');
export function useIsAdmin(): boolean {
  return useMe().data?.roles.some(({ role }) => role === 'admin') ?? false;
}

export function App() {
  const queries = useQueryClient();
  const [loggedOut, setLoggedOut] = useState(false);
  useEffect(() => whenLoggedOut(() => setLoggedOut(true)), []);
  const me = useMe();

  function start(user: UserView) {
    // Nothing that the last person saw may stay on this computer.
    queries.clear();
    queries.setQueryData(['/me', {}], user);
    setLoggedOut(false);
  }
  if (loggedOut || me.error) return <LoginPage onLogin={start} />;
  if (!me.data) return <p className="p-6">Loading…</p>;
  return <Office user={me.data} onLogout={() => setLoggedOut(true)} />;
}

function Office({ user, onLogout }: { user: UserView; onLogout(): void }) {
  const queries = useQueryClient();
  const isAdmin = user.roles.some(({ role }) => role === 'admin');
  const entries = ENTRIES.filter((entry) => isAdmin || !entry.adminOnly);
  const logout = useAction(
    () => call('POST', '/auth/logout'),
    () => {
      onLogout();
      queries.clear();
    },
  );
  return (
    <div className="min-h-screen md:grid md:grid-cols-[14rem_1fr]">
      <nav aria-label="Main" className="bg-panel border-r border-stone-300 p-4 grid gap-1 content-start">
        <p className="font-bold text-brand text-lg px-3">Home Materials</p>
        <p className="text-sm text-stone-600 px-3 pb-2">{user.name}</p>
        {entries.map(({ path, title }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            className={({ isActive }) =>
              `px-3 py-2 rounded-md font-medium ${isActive ? 'bg-brand text-white' : 'hover:bg-stone-200'}`
            }
          >
            {title}
          </NavLink>
        ))}
        <Button kind="plain" busy={logout.isPending} onClick={() => logout.mutate()}>
          Log out
        </Button>
      </nav>
      <Routes>
        {entries.map(({ path, page }) => (
          <Route key={path} path={path} element={page} />
        ))}
        <Route path="/suppliers/:id" element={<SupplierPage />} />
        <Route path="/orders/:id" element={<OrderPage />} />
        <Route path="/parts/:id" element={<PartPage />} />
        <Route path="/complaints/:id" element={<ComplaintPage />} />
        <Route path="*" element={<Page title="This page does not exist">{null}</Page>} />
      </Routes>
    </div>
  );
}
