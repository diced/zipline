import ConfigProvider from '@/components/ConfigProvider';
import { useRequestTime } from '@/components/pages/fileRequests/useRequestTime';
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
import {
  IconClock,
  IconFileArrowRight,
  IconFileZip,
  IconLock,
  IconNote,
  IconUser,
} from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { data, Params, useLoaderData } from 'react-router-dom';
import useSWR from 'swr';
import { useShallow } from 'zustand/shallow';

const DashboardFile = lazy(() => import('@/components/file/DashboardFile'));
const FileViewer = lazy(() => import('@/components/file/DashboardFile/FileViewer'));

type PublicRequest = Extract<Response['/api/file-request/[id]'], { open: boolean }>;

function requestPath(id: string, page: number) {
  return `/api/file-request/${encodeURIComponent(id)}?page=${page}&perpage=9`;
}

export async function loader({ params }: { params: Params<string> }) {
  const [requestResponse, configResponse] = await Promise.all([
    fetch(requestPath(params.id!, 1)),
    fetch('/api/server/public'),
  ]);
  if (!configResponse.ok) throw data('Could not load server settings', { status: 500 });

  const config = (await configResponse.json()) as Response['/api/server/public'];
  if (!requestResponse.ok || `/${params.route?.toLowerCase()}` !== config.fileRequests.route)
    throw data('File request not found', { status: 404 });

  return {
    request: (await requestResponse.json()) as PublicRequest,
    config,
  };
}

export function Component() {
  const { request, config } = useLoaderData<typeof loader>();
  return (
    <ConfigProvider data={{ config: config as unknown as SafeConfig, codeMap: [] }}>
      <RequestPage key={request.id} initial={request} />
    </ConfigProvider>
  );
}

function RequestPage({ initial }: { initial: PublicRequest }) {
  const { t } = useTranslation('fileRequests');
  const [token, setToken] = useState<string>();
  const [filesPage, setFilesPage] = useState(1);
  const [uploaderName, setUploaderName] = useState('');
  const [uploaderNote, setUploaderNote] = useState('');
  const path = requestPath(initial.id, filesPage);
  const {
    data: request = initial,
    error,
    mutate,
  } = useSWR<PublicRequest>(
    [path, token],
    async () => {
      const { data, error } = await fetchApi<PublicRequest>(
        path,
        'GET',
        undefined,
        token ? { 'x-zipline-file-request-token': token } : undefined,
      );
      if (!data) throw new Error(error?.error ?? t('loadError'));
      return data;
    },
    {
      fallbackData: initial,
      keepPreviousData: true,
      revalidateOnMount: false,
      onSuccess: (data) => {
        if (filesPage > (data.filesPages ?? 1)) setFilesPage(data.filesPages ?? 1);
        if (token && data.passwordProtected && data.showReceivedFiles && !data.files) setToken(undefined);
      },
    },
  );
  const now = useRequestTime([request]);
  const open = request.open && (!request.expiresAt || new Date(request.expiresAt) > now);
  const receivedList = useMemo(() => request.files ?? [], [request.files]);
  const totalFilesPages = Math.max(1, request.filesPages ?? 1);
  const totalFilesCount = request.filesTotal ?? receivedList.length;

  const [currentFileId, setCurrentFileId, setNavFiles] = useFileNavStore(
    useShallow((state) => [state.current, state.setCurrent, state.setFiles]),
  );
  const currentFile = currentFileId ? (receivedList.find((file) => file.id === currentFileId) ?? null) : null;
  const receivedFileIds = useMemo(() => receivedList.map((file) => file.id), [receivedList]);

  useEffect(() => {
    setNavFiles(receivedFileIds);
  }, [receivedFileIds, setNavFiles]);

  useEffect(() => () => setCurrentFileId(null), [setCurrentFileId]);

  const storageLimit = request.closeAtBytes ?? request.maxBytes;
  const filesPercent = request.maxFiles
    ? Math.min(100, Math.round((request.receivedFiles / request.maxFiles) * 100))
    : null;
  const storagePercent = storageLimit
    ? Math.min(100, Math.round((request.receivedBytes / storageLimit) * 100))
    : null;
  const remainingFiles =
    request.maxFiles !== null ? Math.max(0, request.maxFiles - request.receivedFiles) : null;
  const remainingBytes = storageLimit ? Math.max(0, storageLimit - request.receivedBytes) : null;

  const handleUploadComplete = (complete: boolean) => {
    if (complete) {
      setUploaderNote((current) => (current === uploaderNote ? '' : current));
      if (filesPage !== 1) return setFilesPage(1);
    }
    void mutate();
  };

  const uploadRequest = {
    id: request.id,
    token,
    allowedTypes: request.allowedTypes,
    allowUploadOptions: request.allowUploadOptions,
    remainingFiles,
    remainingBytes,
    uploaderName: request.allowUploaderInfo ? uploaderName.trim() : undefined,
    uploaderNote: request.allowUploaderInfo ? uploaderNote.trim() : undefined,
  };
  useTitle(t('public.pageTitle', { name: request.name }));

  const passwordForm = useForm({
    initialValues: { password: '' },
    validate: { password: (value) => (value ? null : t('public.passwordRequired')) },
  });

  const unlock = passwordForm.onSubmit(async ({ password }) => {
    const { data: result, error } = await fetchApi<{ token: string }>(
      `/api/file-request/${request.id}`,
      'POST',
      { password },
    );
    if (!result || error) {
      passwordForm.setFieldError('password', t('public.passwordInvalid'));
      return;
    }
    setToken(result.token);
    setFilesPage(1);
    passwordForm.reset();
  });

  const exportUrl = `/api/file-request/${request.id}/export`;

  const unlocked = !request.passwordProtected || !!token;
  const needsUnlock = !unlocked && (open || request.showReceivedFiles);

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

          {error && (
            <Alert color='red' title={t('loadError')}>
              {error.message}
            </Alert>
          )}

          {!open && (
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
                        {t(open ? 'public.passwordDescription' : 'public.passwordClosedDescription')}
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
          ) : open ? (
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
              <FileUploadProvider fileRequest={uploadRequest} onUploadComplete={handleUploadComplete}>
                <UploadFile title={t('public.uploadTitle')} />
              </FileUploadProvider>
            </Paper>
          ) : null}

          {request.showReceivedFiles && unlocked && (
            <Paper withBorder p={{ base: 'sm', sm: 'md' }}>
              <Group justify='space-between' mb='sm'>
                <Group gap='xs'>
                  <Text fw={700}>{t('public.receivedFilesTitle')}</Text>
                  <Badge variant='light' color='gray'>
                    {totalFilesCount}
                  </Badge>
                </Group>
                {request.canExport && (
                  <Button
                    component='a'
                    href={exportUrl}
                    target='_blank'
                    rel='noopener noreferrer'
                    variant='outline'
                    size='compact-sm'
                    leftSection={<IconFileZip size='1rem' />}
                  >
                    {t('downloadZip')}
                  </Button>
                )}
              </Group>
              {receivedList.length ? (
                <>
                  <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing='md'>
                    {receivedList.map((file) => (
                      <Suspense fallback={<Skeleton height={240} animate />} key={file.id}>
                        <DashboardFile file={file} reduce onOpen={(id) => setCurrentFileId(id)} />
                      </Suspense>
                    ))}
                  </SimpleGrid>
                  {totalFilesPages > 1 && (
                    <Center mt='md'>
                      <Pagination
                        value={filesPage}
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
