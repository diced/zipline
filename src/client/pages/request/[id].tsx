import ConfigProvider from '@/components/ConfigProvider';
import UploadFile from '@/components/pages/upload/File';
import FileUploadProvider from '@/components/upload/FileUploadProvider';
import { Response } from '@/lib/api/response';
import { bytes } from '@/lib/bytes';
import { useTitle } from '@/lib/client/hooks/useTitle';
import { useFileNavStore } from '@/lib/client/store/fileNav';
import { SafeConfig } from '@/lib/config/safe';
import { fetchApi } from '@/lib/fetchApi';
import {
  Alert,
  Badge,
  Button,
  Center,
  Container,
  Group,
  Pagination,
  Paper,
  PasswordInput,
  Progress,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import {
  IconClock,
  IconFileArrowRight,
  IconFileZip,
  IconLock,
  IconNote,
  IconUser,
} from '@tabler/icons-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { data, Params, useLoaderData } from 'react-router-dom';
import { useShallow } from 'zustand/shallow';

const DashboardFile = lazy(() => import('@/components/file/DashboardFile'));
const FileViewer = lazy(() => import('@/components/file/DashboardFile/FileViewer'));

type PublicRequest = Extract<Response['/api/file-request/[id]'], { open: boolean }>;

const FILES_PER_PAGE = 9;

export async function loader({ params }: { params: Params<string> }) {
  const route = params.route ? `/${params.route}` : '/request';
  const [requestResponse, configResponse] = await Promise.all([
    fetch(`/api/file-request/${params.id}?route=${encodeURIComponent(route)}`),
    fetch('/api/server/public'),
  ]);
  if (!requestResponse.ok) throw data('File request not found', { status: 404 });
  if (!configResponse.ok) throw data('Could not load server settings', { status: 500 });

  return {
    request: (await requestResponse.json()) as PublicRequest,
    config: (await configResponse.json()) as Response['/api/server/public'],
  };
}

export function Component() {
  const { t } = useTranslation('fileRequests');
  const { request: initialRequest, config } = useLoaderData<typeof loader>();
  const [refreshedState, setRefreshedState] = useState<{ id: string; request: PublicRequest } | null>(null);
  const [tokenState, setTokenState] = useState<{ id: string; token: string } | null>(null);
  const [filesPage, setFilesPage] = useState(1);
  const [uploaderName, setUploaderName] = useState('');
  const [uploaderNote, setUploaderNote] = useState('');
  const [downloadingZip, setDownloadingZip] = useState(false);

  const request = refreshedState?.id === initialRequest.id ? refreshedState.request : initialRequest;
  const token = tokenState?.id === initialRequest.id ? tokenState.token : undefined;
  const receivedList = useMemo(() => request.files ?? [], [request.files]);
  const totalFilesPages = Math.max(1, Math.ceil(receivedList.length / FILES_PER_PAGE));
  const currentFilesPage = Math.min(filesPage, totalFilesPages);
  const pagedReceivedFiles = useMemo(
    () => receivedList.slice((currentFilesPage - 1) * FILES_PER_PAGE, currentFilesPage * FILES_PER_PAGE),
    [receivedList, currentFilesPage],
  );

  const [currentFileId, setCurrentFileId, setNavFiles] = useFileNavStore(
    useShallow((state) => [state.current, state.setCurrent, state.setFiles]),
  );
  const currentFile = currentFileId ? (receivedList.find((file) => file.id === currentFileId) ?? null) : null;
  const receivedFileIds = useMemo(() => receivedList.map((file) => file.id), [receivedList]);

  useEffect(() => {
    setNavFiles(receivedFileIds);
  }, [receivedFileIds, setNavFiles]);

  useEffect(() => () => setCurrentFileId(null), [setCurrentFileId]);

  const storageLimit =
    request.maxBytes && request.closeAtBytes
      ? Math.min(request.maxBytes, request.closeAtBytes)
      : (request.maxBytes ?? request.closeAtBytes);
  const filesPercent = request.maxFiles
    ? Math.min(100, Math.round((request.receivedFiles / request.maxFiles) * 100))
    : null;
  const storagePercent = storageLimit
    ? Math.min(100, Math.round((request.receivedBytes / storageLimit) * 100))
    : null;
  const remainingFiles =
    request.maxFiles !== null ? Math.max(0, request.maxFiles - request.receivedFiles) : null;
  const remainingBytes = storageLimit ? Math.max(0, storageLimit - request.receivedBytes) : null;

  const refreshRequest = useCallback(
    async (accessToken?: string) => {
      const activeToken = accessToken ?? token;
      const { data: refreshed } = await fetchApi<PublicRequest>(
        `/api/file-request/${request.id}?route=${encodeURIComponent(request.route)}`,
        'GET',
        undefined,
        activeToken ? { 'x-zipline-file-request-token': activeToken } : undefined,
      );
      if (refreshed) setRefreshedState({ id: request.id, request: refreshed });
    },
    [request.id, request.route, token],
  );

  const handleUploadComplete = useCallback(() => {
    setUploaderNote('');
    void refreshRequest();
  }, [refreshRequest]);

  const uploadRequest = useMemo(
    () => ({
      id: request.id,
      token,
      allowedTypes: request.allowedTypes,
      allowUploadOptions: request.allowUploadOptions,
      remainingFiles,
      remainingBytes,
      ...(request.allowUploaderInfo && uploaderName.trim() ? { uploaderName: uploaderName.trim() } : {}),
      ...(request.allowUploaderInfo && uploaderNote.trim() ? { uploaderNote: uploaderNote.trim() } : {}),
    }),
    [
      request.id,
      request.allowedTypes,
      request.allowUploadOptions,
      request.allowUploaderInfo,
      token,
      remainingFiles,
      remainingBytes,
      uploaderName,
      uploaderNote,
    ],
  );
  useTitle(t('public.pageTitle', { name: request.name }));

  const passwordForm = useForm({
    initialValues: { password: '' },
    validate: { password: (value) => (value ? null : t('public.passwordRequired')) },
  });

  const unlock = passwordForm.onSubmit(async ({ password }) => {
    const { data: result, error } = await fetchApi<{ token: string }>(
      `/api/file-request/${request.id}?route=${encodeURIComponent(request.route)}`,
      'POST',
      { password },
    );
    if (!result || error) {
      passwordForm.setFieldError('password', t('public.passwordInvalid'));
      return;
    }
    setTokenState({ id: request.id, token: result.token });
    passwordForm.reset();
    if (request.showReceivedFiles) void refreshRequest(result.token);
  });

  const handleDownloadZip = useCallback(async () => {
    const exportUrl = `/api/file-request/${request.id}/export?route=${encodeURIComponent(request.route)}`;
    if (!token) {
      window.open(exportUrl, '_blank');
      return;
    }

    setDownloadingZip(true);
    try {
      const res = await fetch(exportUrl, {
        headers: { 'x-zipline-file-request-token': token },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? t('public.downloadZipFailed'));
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${request.name}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (error) {
      notifications.show({
        message: error instanceof Error ? error.message : t('public.downloadZipFailed'),
        color: 'red',
      });
    } finally {
      setDownloadingZip(false);
    }
  }, [request.id, request.name, request.route, t, token]);

  const unlocked = !request.passwordProtected || !!token;
  const needsUnlock = !unlocked && (request.open || request.showReceivedFiles);

  return (
    <>
      {request.showReceivedFiles && unlocked && (
        <Suspense fallback={null}>
          <FileViewer
            open={!!currentFile}
            setOpen={(open) => setCurrentFileId(open ? (currentFile?.id ?? null) : null)}
            file={currentFile}
            reduce
            sequenced
          />
        </Suspense>
      )}

      <Container size='md' my={{ base: 'md', sm: 'xl' }}>
        <Stack gap='md'>
          <div>
            <Group gap='xs' mb={4}>
              <IconFileArrowRight size='1.5rem' />
              <Title order={1}>{request.name}</Title>
            </Group>
            {request.description && (
              <Text c='dimmed' style={{ whiteSpace: 'pre-wrap' }}>
                {request.description}
              </Text>
            )}
            {request.expiresAt && (
              <Group gap={6} mt={6}>
                <IconClock size='0.9rem' />
                <Text c='dimmed' size='xs'>
                  {t('public.closesAt', { date: new Date(request.expiresAt).toLocaleString() })}
                </Text>
              </Group>
            )}
          </div>

          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing='sm'>
            <Paper withBorder p='sm'>
              <Text c='dimmed' size='xs'>
                {t('public.filesReceived')}
              </Text>
              <Text fw={700}>
                {request.receivedFiles}
                {request.maxFiles ? ` / ${request.maxFiles}` : ''}
              </Text>
              {filesPercent !== null && (
                <Progress
                  value={filesPercent}
                  size='xs'
                  mt={6}
                  color={filesPercent >= 100 ? 'red' : filesPercent >= 80 ? 'yellow' : undefined}
                />
              )}
            </Paper>
            <Paper withBorder p='sm'>
              <Text c='dimmed' size='xs'>
                {t('public.sizeReceived')}
              </Text>
              <Text fw={700}>
                {bytes(request.receivedBytes)}
                {storageLimit ? ` / ${bytes(storageLimit)}` : ''}
              </Text>
              {storagePercent !== null && (
                <Progress
                  value={storagePercent}
                  size='xs'
                  mt={6}
                  color={storagePercent >= 100 ? 'red' : storagePercent >= 80 ? 'yellow' : undefined}
                />
              )}
            </Paper>
            <Paper withBorder p='sm'>
              <Text c='dimmed' size='xs'>
                {t('public.acceptedTypes')}
              </Text>
              <Group gap={5} mt={4}>
                {request.allowedTypes.length ? (
                  request.allowedTypes.map((type) => (
                    <Badge key={type} variant='outline' color='gray'>
                      {type}
                    </Badge>
                  ))
                ) : (
                  <Text fw={700}>{t('public.anyType')}</Text>
                )}
              </Group>
            </Paper>
          </SimpleGrid>

          {!request.open && (
            <Alert color='gray' title={t('public.closedTitle')}>
              {t('public.closedDescription')}
            </Alert>
          )}

          {needsUnlock ? (
            <Paper withBorder p='lg'>
              <Center>
                <form onSubmit={unlock} style={{ width: '100%', maxWidth: 420 }}>
                  <Stack>
                    <div>
                      <Group gap='xs'>
                        <IconLock size='1.2rem' />
                        <Text fw={700}>{t('public.passwordTitle')}</Text>
                      </Group>
                      <Text c='dimmed' size='sm'>
                        {t(request.open ? 'public.passwordDescription' : 'public.passwordClosedDescription')}
                      </Text>
                    </div>
                    <PasswordInput autoFocus {...passwordForm.getInputProps('password')} />
                    <Button type='submit' loading={passwordForm.submitting}>
                      {t('public.unlock')}
                    </Button>
                  </Stack>
                </form>
              </Center>
            </Paper>
          ) : request.open ? (
            <Paper withBorder p={{ base: 'sm', sm: 'md' }}>
              {request.allowUploaderInfo && (
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing='sm' mb='md'>
                  <TextInput
                    label={t('public.uploaderName')}
                    placeholder={t('public.uploaderNamePlaceholder')}
                    leftSection={<IconUser size='1rem' />}
                    maxLength={120}
                    value={uploaderName}
                    onChange={(event) => setUploaderName(event.currentTarget.value)}
                  />
                  <Textarea
                    label={t('public.uploaderNote')}
                    placeholder={t('public.uploaderNotePlaceholder')}
                    leftSection={<IconNote size='1rem' />}
                    autosize
                    minRows={1}
                    maxRows={3}
                    maxLength={500}
                    value={uploaderNote}
                    onChange={(event) => setUploaderNote(event.currentTarget.value)}
                  />
                </SimpleGrid>
              )}
              <ConfigProvider data={{ config: config as unknown as SafeConfig, codeMap: [] }}>
                <FileUploadProvider fileRequest={uploadRequest} onUploadComplete={handleUploadComplete}>
                  <UploadFile
                    title={t('public.uploadTitle')}
                    fileRequest
                    hideOptions={!request.allowUploadOptions}
                  />
                </FileUploadProvider>
              </ConfigProvider>
            </Paper>
          ) : null}

          {request.showReceivedFiles && unlocked && (
            <Paper withBorder p={{ base: 'sm', sm: 'md' }}>
              <Group justify='space-between' mb='sm'>
                <Group gap='xs'>
                  <Text fw={700}>{t('public.receivedFilesTitle')}</Text>
                  <Badge variant='light' color='gray'>
                    {receivedList.length}
                  </Badge>
                </Group>
                {receivedList.length > 0 && (
                  <Button
                    variant='outline'
                    size='compact-sm'
                    loading={downloadingZip}
                    leftSection={<IconFileZip size='1rem' />}
                    onClick={() => void handleDownloadZip()}
                  >
                    {t('downloadZip')}
                  </Button>
                )}
              </Group>
              {receivedList.length ? (
                <>
                  <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing='md'>
                    {pagedReceivedFiles.map((file) => (
                      <Suspense fallback={<Skeleton height={240} animate />} key={file.id}>
                        <DashboardFile file={file} reduce onOpen={(id) => setCurrentFileId(id)} />
                      </Suspense>
                    ))}
                  </SimpleGrid>
                  {totalFilesPages > 1 && (
                    <Center mt='md'>
                      <Pagination
                        value={currentFilesPage}
                        onChange={setFilesPage}
                        total={totalFilesPages}
                        size='sm'
                      />
                    </Center>
                  )}
                </>
              ) : (
                <Text c='dimmed' size='sm'>
                  {t('public.noReceivedFiles')}
                </Text>
              )}
            </Paper>
          )}

          <Text c='dimmed' size='xs' ta='center'>
            {t(request.showReceivedFiles ? 'public.privacyWithList' : 'public.privacy')}
          </Text>
        </Stack>
      </Container>
    </>
  );
}

Component.displayName = 'FileRequest';
