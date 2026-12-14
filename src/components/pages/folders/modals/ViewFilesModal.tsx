import { Folder } from '@/lib/db/models/folder';
import { Group, Modal, SimpleGrid, Skeleton, Text } from '@mantine/core';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';

const DashboardFile = lazy(() => import('@/components/file/DashboardFile'));

export default function ViewFilesModal({
  folder,
  opened,
  onClose,
}: {
  folder: Folder | null;
  opened: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('folders');

  return (
    <Modal
      size='auto'
      zIndex={100}
      centered
      title={t('viewFiles.title', { name: folder?.name })}
      opened={opened}
      onClose={onClose}
    >
      {folder?.files?.length === 0 ? null : (
        <SimpleGrid
          my='sm'
          spacing='md'
          cols={{
            base: 1,
            md: 2,
            lg: 3,
          }}
          pos='relative'
        >
          {folder?.files?.map((file) => (
            <Suspense fallback={<Skeleton height={350} animate />} key={file.id}>
              <DashboardFile file={file} key={file.id} />
            </Suspense>
          ))}
        </SimpleGrid>
      )}

      <Group justify='space-between' mt='xs'>
        <Text size='sm' c='dimmed'>
          {folder?.id}
        </Text>
        <Text size='sm' c='dimmed'>
          {t('viewFiles.found', { amount: folder?.files?.length ?? '' })}
        </Text>
      </Group>
    </Modal>
  );
}
