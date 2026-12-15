import { useConfig } from '@/components/ConfigProvider';
import DashboardFileRequests from '@/components/pages/fileRequests';
import { useTitle } from '@/lib/client/hooks/useTitle';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';

export function Component() {
  const config = useConfig();
  const { t } = useTranslation('fileRequests');
  useTitle(t('title'));

  if (!config.features.fileRequests) return <Navigate to='/dashboard' replace />;

  return <DashboardFileRequests />;
}

Component.displayName = 'Dashboard/FileRequests';
