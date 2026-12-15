import { useConfig } from '@/components/ConfigProvider';
import { useApiPagination } from '@/components/pages/files/useApiPagination';
import { useFileNavStore } from '@/lib/client/store/fileNav';
import { Button, Center, Group, Modal, Pagination, SimpleGrid, Skeleton, Text } from '@mantine/core';
import { IconFileZip } from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/shallow';
import { mutateFileRequests } from '../actions';
import { type FileRequest, getFileRequestPath } from '../types';

const DashboardFile = lazy(() => import('@/components/file/DashboardFile'));
const FileViewer = lazy(() => import('@/components/file/DashboardFile/FileViewer'));

export default function ViewRequestFilesModal({
  request,
  onClose,
}: {
  request: FileRequest | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(['fileRequests', 'common']);
  const route = useConfig().fileRequests.route;
  const [page, setPage] = useState(1);

  const { data: files, isLoading } = useApiPagination(
    request ? { page, perpage: 15, fileRequestId: request.id } : null,
    {
      onSuccess: (data) => {
        if (data.pages && data.pages > 0 && page > data.pages) setPage(data.pages);
      },
    },
  );

  const [currentFileId, setCurrentFileId, setNavFiles] = useFileNavStore(
    useShallow((state) => [state.current, state.setCurrent, state.setFiles]),
  );

  const fileIds = useMemo(() => (files?.page ?? []).map((file) => file.id), [files?.page]);
  const activeFile =
    request && currentFileId ? (files?.page.find((file) => file.id === currentFileId) ?? null) : null;

  useEffect(() => {
    if (request) setNavFiles(fileIds);
  }, [request, fileIds, setNavFiles]);

  const handleClose = () => {
    setCurrentFileId(null);
    setPage(1);
    onClose();
    void mutateFileRequests();
  };

  return (
    <>
      <Suspense fallback={null}>
        <FileViewer
          open={!!activeFile}
          setOpen={(open) => {
            if (!open) setCurrentFileId(null);
          }}
          file={activeFile}
          sequenced
        />
      </Suspense>

      <Modal
        size='xl'
        zIndex={100}
        centered
        opened={!!request}
        onClose={handleClose}
        title={t('viewFiles.title', { name: request?.name })}
      >
        {isLoading ? (
          <SimpleGrid my='sm' spacing='md' cols={{ base: 1, md: 2, lg: 3 }}>
            <Skeleton height={240} animate />
            <Skeleton height={240} animate />
            <Skeleton height={240} animate />
          </SimpleGrid>
        ) : files?.page.length ? (
          <>
            <SimpleGrid my='sm' spacing='md' cols={{ base: 1, md: 2, lg: 3 }} pos='relative'>
              {files.page.map((file) => (
                <Suspense fallback={<Skeleton height={240} animate />} key={file.id}>
                  <DashboardFile file={file} onOpen={(fileId) => setCurrentFileId(fileId)} />
                </Suspense>
              ))}
            </SimpleGrid>
            {(files.pages ?? 1) > 1 && (
              <Center mt='md'>
                <Pagination value={page} onChange={setPage} total={files.pages ?? 1} />
              </Center>
            )}
          </>
        ) : (
          <Text c='dimmed' size='sm' ta='center' py='lg'>
            {t('viewFiles.empty')}
          </Text>
        )}

        <Group justify='space-between' mt='xs'>
          <Text size='sm' c='dimmed'>
            {request ? getFileRequestPath(request, route) : ''}
          </Text>
          <Group gap='sm'>
            {request && (files?.total ?? request.receivedFiles) > 0 && (
              <Button
                component='a'
                href={`/api/user/file-requests/${request.id}/export`}
                target='_blank'
                variant='outline'
                size='compact-sm'
                leftSection={<IconFileZip size='1rem' />}
              >
                {t('downloadZip')}
              </Button>
            )}
            <Text size='sm' c='dimmed'>
              {t('viewFiles.found', { count: files?.total ?? request?.receivedFiles ?? 0 })}
            </Text>
          </Group>
        </Group>
      </Modal>
    </>
  );
}
