import { listAdminDanceStyles } from '@/lib/admin/styles-actions';
import AdminStylesClient from './AdminStylesClient';

export const dynamic = 'force-dynamic';

export default async function AdminCategoriasPage() {
  const styles = await listAdminDanceStyles();
  return <AdminStylesClient initialStyles={styles} />;
}
