import AdminTableSkeleton from '@/components/skeletons/AdminTableSkeleton';

export default function AdminCategoriasLoading() {
  return (
    <AdminTableSkeleton
      columns="1.8fr 1.1fr 1.3fr 120px 150px"
      showAction
      showSearch
      showFilters
      showPagination
      withRowActions
    />
  );
}
