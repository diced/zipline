import DiscordComponentEmbedBuilder from '@/components/DiscordComponentEmbedBuilder';
import FolderComboboxOptions from '@/components/folders/FolderComboboxOptions';
import { Response } from '@/lib/api/response';
import { bytes } from '@/lib/bytes';
import { useFolders } from '@/lib/client/hooks/useFolders';
import { useFileNavStore } from '@/lib/client/store/fileNav';
import {
  defaultDiscordFileRequestComponentEmbed,
  type DiscordComponentEmbed,
  type DiscordFileRequestPreviewMode,
} from '@/lib/discord';
import { fetchApi } from '@/lib/fetchApi';
import {
  DEFAULT_FILE_REQUEST_ROUTE,
  isValidFileRequestRoute,
  isValidFileRequestVanity,
  normalizeFileRequestRoute,
} from '@/lib/fileRequestTypes';
import { buildFolderHierarchy } from '@/lib/folderHierarchy';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Center,
  Collapse,
  Combobox,
  CopyButton,
  Divider,
  Group,
  Image,
  InputBase,
  Modal,
  MultiSelect,
  NumberInput,
  Pagination,
  Paper,
  PasswordInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Switch,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
  useCombobox,
} from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import {
  IconCheck,
  IconClipboardCopy,
  IconClock,
  IconDatabase,
  IconEdit,
  IconExternalLink,
  IconFileArrowRight,
  IconFiles,
  IconFileZip,
  IconFilter,
  IconFolderPlus,
  IconKey,
  IconLink,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconQrcode,
  IconSearch,
  IconTag,
  IconTextCaption,
  IconTrash,
} from '@tabler/icons-react';
import QRCode from 'qrcode';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { useShallow } from 'zustand/shallow';

const DashboardFile = lazy(() => import('@/components/file/DashboardFile'));
const FileViewer = lazy(() => import('@/components/file/DashboardFile/FileViewer'));

type FileRequestList = Extract<Response['/api/user/file-requests'], any[]>;
type FileRequest = FileRequestList[number];

type FormValues = {
  name: string;
  route: string;
  vanity: string;
  description: string;
  enabled: boolean;
  showReceivedFiles: boolean;
  allowUploaderInfo: boolean;
  allowUploadOptions: boolean;
  discordPreviewMode: DiscordFileRequestPreviewMode;
  discordComponentEmbed: DiscordComponentEmbed;
  tagIds: string[];
  password: string;
  removePassword: boolean;
  expiresEnabled: boolean;
  expiresAt: Date | null;
  maxFilesEnabled: boolean;
  maxFiles: number | string;
  storageLimitEnabled: boolean;
  storageLimit: number | string;
  storageLimitUnit: SizeUnit;
  closeSizeEnabled: boolean;
  closeSize: number | string;
  closeSizeUnit: SizeUnit;
  allowedTypes: string[];
  folderId: string | null;
};

const sizeUnits = {
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
} as const;

type SizeUnit = keyof typeof sizeUnits;

function editableSize(value: number | null): { amount: number | string; unit: SizeUnit } {
  if (!value) return { amount: '', unit: 'MB' };
  const unit =
    (Object.entries(sizeUnits) as [SizeUnit, number][])
      .reverse()
      .find(([, multiplier]) => value >= multiplier)?.[0] ?? 'KB';
  return { amount: Number((value / sizeUnits[unit]).toFixed(2)), unit };
}

const initialValues: FormValues = {
  name: '',
  route: DEFAULT_FILE_REQUEST_ROUTE,
  vanity: '',
  description: '',
  enabled: true,
  showReceivedFiles: false,
  allowUploaderInfo: false,
  allowUploadOptions: true,
  discordPreviewMode: 'default',
  discordComponentEmbed: defaultDiscordFileRequestComponentEmbed(),
  tagIds: [],
  password: '',
  removePassword: false,
  expiresEnabled: false,
  expiresAt: null,
  maxFilesEnabled: false,
  maxFiles: '',
  storageLimitEnabled: false,
  storageLimit: '',
  storageLimitUnit: 'GB',
  closeSizeEnabled: false,
  closeSize: '',
  closeSizeUnit: 'GB',
  allowedTypes: [],
  folderId: null,
};

export default function DashboardFileRequests() {
  const { t } = useTranslation(['fileRequests', 'common']);
  const { data, error, isLoading, mutate } = useSWR<FileRequestList>('/api/user/file-requests');
  const { data: folders } = useFolders();
  const { data: userTags } = useSWR<Extract<Response['/api/user/tags'], any[]>>('/api/user/tags');
  const [searchParams, setSearchParams] = useSearchParams();
  const preselectedFolderParam = searchParams.get('folder');
  const [editing, setEditing] = useState<FileRequest | null>(null);
  const [viewing, setViewing] = useState<FileRequest | null>(null);
  const [qrTarget, setQrTarget] = useState<{ name: string; url: string; dataUrl: string } | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [filesPage, setFilesPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(() => !!preselectedFolderParam);
  const [now] = useState(() => new Date());

  const { data: viewingFiles, isLoading: viewingFilesLoading } = useSWR<Response['/api/user/files']>(
    viewing ? `/api/user/files?fileRequest=${viewing.id}&page=${filesPage}&perpage=15` : null,
  );

  const [currentFileId, setCurrentFileId, setNavFiles] = useFileNavStore(
    useShallow((state) => [state.current, state.setCurrent, state.setFiles]),
  );
  const viewingFileIds = useMemo(
    () => (viewingFiles?.page ?? []).map((file) => file.id),
    [viewingFiles?.page],
  );
  const activeViewingFile =
    viewing && currentFileId ? (viewingFiles?.page.find((file) => file.id === currentFileId) ?? null) : null;

  useEffect(() => {
    if (viewing) setNavFiles(viewingFileIds);
  }, [viewing, viewingFileIds, setNavFiles]);

  const folderCombobox = useCombobox();
  const [folderSearch, setFolderSearch] = useState('');

  const folderOptions = useMemo(() => {
    if (!folders) return [];
    return buildFolderHierarchy(folders);
  }, [folders]);

  const form = useForm<FormValues>({
    initialValues: {
      ...initialValues,
      folderId: preselectedFolderParam,
    },
    validate: {
      name: (value) => (value.trim() ? null : t('form.nameRequired')),
      route: (value) => (isValidFileRequestRoute(value) ? null : t('form.routeInvalid')),
      vanity: (value) => {
        const trimmed = value.trim();
        return !trimmed || isValidFileRequestVanity(trimmed) ? null : t('form.vanityInvalid');
      },
      maxFiles: (value, values) => (values.maxFilesEnabled && value === '' ? t('form.limitRequired') : null),
      storageLimit: (value, values) =>
        values.storageLimitEnabled && value === '' ? t('form.limitRequired') : null,
      closeSize: (value, values) => {
        if (values.closeSizeEnabled && value === '') return t('form.limitRequired');
        if (
          values.closeSizeEnabled &&
          values.storageLimitEnabled &&
          value !== '' &&
          values.storageLimit !== '' &&
          Number(value) * sizeUnits[values.closeSizeUnit] >
            Number(values.storageLimit) * sizeUnits[values.storageLimitUnit]
        )
          return t('form.closeSizeAboveLimit');
        return null;
      },
      expiresAt: (value, values) =>
        values.expiresEnabled && value === null ? t('form.expirationRequired') : null,
    },
  });

  const closeModal = () => {
    setModalOpen(false);
    if (preselectedFolderParam) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('folder');
          return next;
        },
        { replace: true },
      );
    }
  };

  const openCreate = (preselectedFolderId?: string | null) => {
    const selectedFolder = preselectedFolderId
      ? folderOptions.find((f) => f.id === preselectedFolderId)
      : null;
    setEditing(null);
    form.setValues({
      ...initialValues,
      folderId: preselectedFolderId ?? null,
    });
    form.resetDirty();
    setFolderSearch(selectedFolder?.path ?? t('form.rootFolder'));
    setModalOpen(true);
  };

  const openQr = async (request: FileRequest, url: string) => {
    const dataUrl = await QRCode.toDataURL(url, { width: 280, margin: 2 });
    setQrTarget({ name: request.name, url, dataUrl });
  };

  const toggleEnabled = async (request: FileRequest) => {
    setTogglingId(request.id);
    const { error: toggleError } = await fetchApi(`/api/user/file-requests/${request.id}`, 'PATCH', {
      enabled: !request.enabled,
    });
    setTogglingId(null);
    if (toggleError) {
      notifications.show({
        title: t('notifications.saveFailed'),
        message: toggleError.error,
        color: 'red',
      });
      return;
    }
    notifications.show({
      message: t(request.enabled ? 'notifications.paused' : 'notifications.resumed'),
      color: 'green',
    });
    await mutate();
  };

  const openEdit = (request: FileRequest) => {
    const storageLimit = editableSize(request.maxBytes);
    const closeSize = editableSize(request.closeAtBytes);
    const selectedFolder = folderOptions.find((f) => f.id === request.folderId);
    setEditing(request);
    form.setValues({
      name: request.name,
      route: request.route ?? DEFAULT_FILE_REQUEST_ROUTE,
      vanity: request.vanity ?? '',
      description: request.description ?? '',
      enabled: request.enabled,
      showReceivedFiles: request.showReceivedFiles,
      allowUploaderInfo: request.allowUploaderInfo,
      allowUploadOptions: request.allowUploadOptions ?? true,
      discordPreviewMode: request.discordPreviewMode ?? 'default',
      discordComponentEmbed: request.discordComponentEmbed ?? defaultDiscordFileRequestComponentEmbed(),
      tagIds: request.tagIds ?? [],
      password: '',
      removePassword: false,
      expiresEnabled: request.expiresAt !== null,
      expiresAt: request.expiresAt ? new Date(request.expiresAt) : null,
      maxFilesEnabled: request.maxFiles !== null,
      maxFiles: request.maxFiles ?? '',
      storageLimitEnabled: request.maxBytes !== null,
      storageLimit: storageLimit.amount,
      storageLimitUnit: storageLimit.unit,
      closeSizeEnabled: request.closeAtBytes !== null,
      closeSize: closeSize.amount,
      closeSizeUnit: closeSize.unit,
      allowedTypes: request.allowedTypes,
      folderId: request.folderId,
    });
    form.resetDirty();
    setFolderSearch(selectedFolder?.path ?? request.folderName ?? t('form.rootFolder'));
    setModalOpen(true);
  };

  const submit = form.onSubmit(async (values) => {
    const payload = {
      name: values.name.trim(),
      route: normalizeFileRequestRoute(values.route),
      vanity: values.vanity.trim() || null,
      description: values.description.trim() || null,
      enabled: values.enabled,
      showReceivedFiles: values.showReceivedFiles,
      allowUploaderInfo: values.allowUploaderInfo,
      allowUploadOptions: values.allowUploadOptions,
      discordPreviewMode: values.discordPreviewMode,
      discordComponentEmbed:
        values.discordPreviewMode === 'components'
          ? { ...values.discordComponentEmbed, enabled: true }
          : null,
      tagIds: values.tagIds,
      expiresAt: values.expiresEnabled ? (values.expiresAt?.toISOString() ?? null) : null,
      maxFiles: values.maxFilesEnabled && values.maxFiles !== '' ? Number(values.maxFiles) : null,
      maxBytes:
        values.storageLimitEnabled && values.storageLimit !== ''
          ? Math.round(Number(values.storageLimit) * sizeUnits[values.storageLimitUnit])
          : null,
      closeAtBytes:
        values.closeSizeEnabled && values.closeSize !== ''
          ? Math.round(Number(values.closeSize) * sizeUnits[values.closeSizeUnit])
          : null,
      allowedTypes: values.allowedTypes.map((value) => value.trim()).filter(Boolean),
      folderId: values.folderId || null,
      ...(values.removePassword ? { password: null } : values.password ? { password: values.password } : {}),
    };

    const route = editing ? `/api/user/file-requests/${editing.id}` : '/api/user/file-requests';
    const { error: saveError } = await fetchApi(route, editing ? 'PATCH' : 'POST', payload);
    if (saveError) {
      notifications.show({
        title: t('notifications.saveFailed'),
        message: saveError.error,
        color: 'red',
      });
      return;
    }

    notifications.show({
      message: t(editing ? 'notifications.updated' : 'notifications.created'),
      color: 'green',
    });
    closeModal();
    await mutate();
  });

  const remove = (request: FileRequest) => {
    modals.openConfirmModal({
      title: t('delete.title', { name: request.name }),
      children: <Text size='sm'>{t('delete.description')}</Text>,
      confirmProps: { color: 'red' },
      labels: { cancel: t('common:actions.cancel'), confirm: t('delete.confirm') },
      onConfirm: async () => {
        const { error: deleteError } = await fetchApi(`/api/user/file-requests/${request.id}`, 'DELETE');
        if (deleteError) {
          notifications.show({
            title: t('notifications.deleteFailed'),
            message: deleteError.error,
            color: 'red',
          });
          return;
        }
        notifications.show({ message: t('notifications.deleted'), color: 'green' });
        await mutate();
      },
    });
  };

  return (
    <>
      <Suspense fallback={null}>
        <FileViewer
          open={!!activeViewingFile}
          setOpen={(open) => {
            if (!open) setCurrentFileId(null);
          }}
          file={activeViewingFile}
          sequenced
        />
      </Suspense>

      <Modal
        size='xl'
        zIndex={100}
        centered
        opened={!!viewing}
        onClose={() => {
          setCurrentFileId(null);
          setViewing(null);
          void mutate();
        }}
        title={t('viewFiles.title', { name: viewing?.name })}
      >
        {viewingFilesLoading ? (
          <SimpleGrid my='sm' spacing='md' cols={{ base: 1, md: 2, lg: 3 }}>
            <Skeleton height={240} animate />
            <Skeleton height={240} animate />
            <Skeleton height={240} animate />
          </SimpleGrid>
        ) : viewingFiles?.page.length ? (
          <>
            <SimpleGrid my='sm' spacing='md' cols={{ base: 1, md: 2, lg: 3 }} pos='relative'>
              {viewingFiles.page.map((file) => (
                <Suspense fallback={<Skeleton height={240} animate />} key={file.id}>
                  <DashboardFile file={file} onOpen={(fileId) => setCurrentFileId(fileId)} />
                </Suspense>
              ))}
            </SimpleGrid>
            {(viewingFiles.pages ?? 1) > 1 && (
              <Center mt='md'>
                <Pagination value={filesPage} onChange={setFilesPage} total={viewingFiles.pages ?? 1} />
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
            {viewing ? `${viewing.route}/${viewing.vanity ?? viewing.id}` : ''}
          </Text>
          <Group gap='sm'>
            {viewing && (viewingFiles?.total ?? viewing.receivedFiles) > 0 && (
              <Button
                component='a'
                href={`/api/user/file-requests/${viewing.id}/export`}
                target='_blank'
                variant='outline'
                size='compact-sm'
                leftSection={<IconFileZip size='1rem' />}
              >
                {t('downloadZip')}
              </Button>
            )}
            <Text size='sm' c='dimmed'>
              {t('viewFiles.found', { count: viewingFiles?.total ?? viewing?.receivedFiles ?? 0 })}
            </Text>
          </Group>
        </Group>
      </Modal>

      <Modal
        centered
        opened={modalOpen}
        onClose={closeModal}
        title={editing ? t('form.editTitle') : t('form.createTitle')}
      >
        <form onSubmit={submit}>
          <Stack gap='sm'>
            <TextInput
              withAsterisk
              label={t('form.name')}
              placeholder={t('form.namePlaceholder')}
              leftSection={<IconTextCaption size='1rem' />}
              {...form.getInputProps('name')}
            />

            <div>
              <Group gap='xs' align='flex-start' wrap='nowrap'>
                <TextInput
                  label={t('form.route')}
                  placeholder={t('form.routePlaceholder')}
                  leftSection={<IconLink size='1rem' />}
                  w={150}
                  {...form.getInputProps('route')}
                />
                <TextInput
                  label={t('form.vanity')}
                  placeholder={t('form.vanityPlaceholder')}
                  style={{ flex: 1 }}
                  {...form.getInputProps('vanity')}
                />
              </Group>
              <Text c='dimmed' size='xs' mt={4}>
                {`${normalizeFileRequestRoute(form.values.route)}/${form.values.vanity.trim() || (editing?.id ?? 'id')}`}
              </Text>
            </div>

            <Textarea
              label={t('form.description')}
              description={t('form.descriptionHelp')}
              autosize
              minRows={2}
              maxRows={4}
              {...form.getInputProps('description')}
            />

            <Combobox
              store={folderCombobox}
              withinPortal={false}
              onOptionSubmit={(value) => {
                if (value === '__root__') {
                  setFolderSearch(t('form.rootFolder'));
                  form.setFieldValue('folderId', null);
                } else {
                  const selected = folderOptions.find((f) => f.id === value);
                  setFolderSearch(selected?.path || '');
                  form.setFieldValue('folderId', value);
                }
                folderCombobox.closeDropdown();
              }}
            >
              <Combobox.Target>
                <InputBase
                  label={t('form.folder')}
                  description={t('form.folderHelp')}
                  rightSection={<Combobox.Chevron />}
                  leftSection={<IconFolderPlus size='1rem' />}
                  value={folderSearch}
                  onChange={(event) => {
                    folderCombobox.openDropdown();
                    folderCombobox.updateSelectedOptionIndex();
                    setFolderSearch(event.currentTarget.value);
                  }}
                  onClick={() => {
                    folderCombobox.openDropdown();
                    setFolderSearch('');
                  }}
                  onFocus={() => {
                    folderCombobox.openDropdown();
                    setFolderSearch('');
                  }}
                  onBlur={() => {
                    folderCombobox.closeDropdown();
                    if (form.values.folderId === null) {
                      setFolderSearch(t('form.rootFolder'));
                    } else {
                      const selected = folderOptions.find((f) => f.id === form.values.folderId);
                      setFolderSearch(selected?.path || '');
                    }
                  }}
                  placeholder={t('form.rootFolder')}
                  rightSectionPointerEvents='none'
                />
              </Combobox.Target>

              <Combobox.Dropdown>
                <FolderComboboxOptions
                  folderOptions={folderOptions}
                  searchValue={folderSearch}
                  additionalOptions={
                    <Combobox.Option value='__root__'>{t('form.rootFolder')}</Combobox.Option>
                  }
                />
              </Combobox.Dropdown>
            </Combobox>

            <Divider />

            <div>
              <Text c='dimmed' size='sm'>
                <b>{t('form.sections.limits')}</b>
              </Text>
              <Text c='dimmed' size='xs'>
                {t('form.sections.limitsHelp')}
              </Text>
            </div>

            <div>
              <Switch
                label={t('form.storageLimit')}
                description={t('form.storageLimitHelp')}
                {...form.getInputProps('storageLimitEnabled', { type: 'checkbox' })}
              />
              <Collapse expanded={form.values.storageLimitEnabled}>
                <Group gap='xs' align='flex-start' wrap='nowrap' pt='xs'>
                  <NumberInput
                    aria-label={t('form.storageLimit')}
                    placeholder={t('form.sizePlaceholder')}
                    leftSection={<IconDatabase size='1rem' />}
                    min={0.01}
                    decimalScale={2}
                    style={{ flex: 1 }}
                    {...form.getInputProps('storageLimit')}
                  />
                  <Select
                    aria-label={t('form.sizeUnit')}
                    data={Object.keys(sizeUnits)}
                    allowDeselect={false}
                    w={84}
                    comboboxProps={{ withinPortal: true }}
                    {...form.getInputProps('storageLimitUnit')}
                  />
                </Group>
              </Collapse>
            </div>

            <div>
              <Switch
                label={t('form.stopAfterFiles')}
                description={t('form.stopAfterFilesHelp')}
                {...form.getInputProps('maxFilesEnabled', { type: 'checkbox' })}
              />
              <Collapse expanded={form.values.maxFilesEnabled}>
                <NumberInput
                  pt='xs'
                  aria-label={t('form.maxFiles')}
                  placeholder={t('form.fileCountPlaceholder')}
                  leftSection={<IconFiles size='1rem' />}
                  min={1}
                  max={1000}
                  allowDecimal={false}
                  {...form.getInputProps('maxFiles')}
                />
              </Collapse>
            </div>

            <div>
              <Switch
                label={t('form.stopAfterSize')}
                description={t('form.stopAfterSizeHelp')}
                {...form.getInputProps('closeSizeEnabled', { type: 'checkbox' })}
              />
              <Collapse expanded={form.values.closeSizeEnabled}>
                <Group gap='xs' align='flex-start' wrap='nowrap' pt='xs'>
                  <NumberInput
                    aria-label={t('form.closeSize')}
                    placeholder={t('form.sizePlaceholder')}
                    leftSection={<IconDatabase size='1rem' />}
                    min={0.01}
                    decimalScale={2}
                    style={{ flex: 1 }}
                    {...form.getInputProps('closeSize')}
                  />
                  <Select
                    aria-label={t('form.sizeUnit')}
                    data={Object.keys(sizeUnits)}
                    allowDeselect={false}
                    w={84}
                    comboboxProps={{ withinPortal: true }}
                    {...form.getInputProps('closeSizeUnit')}
                  />
                </Group>
              </Collapse>
            </div>

            <div>
              <Switch
                label={t('form.stopAtTime')}
                description={t('form.stopAtTimeHelp')}
                {...form.getInputProps('expiresEnabled', { type: 'checkbox' })}
              />
              <Collapse expanded={form.values.expiresEnabled}>
                <DateTimePicker
                  pt='xs'
                  clearable
                  minDate={now}
                  aria-label={t('form.expiresAt')}
                  placeholder={t('form.timePlaceholder')}
                  leftSection={<IconClock size='1rem' />}
                  popoverProps={{ withinPortal: true }}
                  {...form.getInputProps('expiresAt')}
                />
              </Collapse>
            </div>

            <Divider />

            <Text c='dimmed' size='sm'>
              <b>{t('form.sections.access')}</b>
            </Text>

            <TagsInput
              label={t('form.allowedTypes')}
              description={t('form.allowedTypesHelp')}
              placeholder={t('form.allowedTypesPlaceholder')}
              leftSection={<IconFilter size='1rem' />}
              splitChars={[',', ' ']}
              clearable
              {...form.getInputProps('allowedTypes')}
            />

            <PasswordInput
              label={t('form.password')}
              description={editing ? t('form.passwordEditHelp') : t('form.passwordHelp')}
              leftSection={<IconKey size='1rem' />}
              autoComplete='off'
              disabled={form.values.removePassword}
              {...form.getInputProps('password')}
            />

            {editing?.passwordProtected && (
              <Switch
                label={t('form.removePassword')}
                {...form.getInputProps('removePassword', { type: 'checkbox' })}
              />
            )}

            <Switch
              label={t('form.showReceivedFiles')}
              description={t('form.showReceivedFilesHelp')}
              {...form.getInputProps('showReceivedFiles', { type: 'checkbox' })}
            />

            <Switch
              label={t('form.allowUploaderInfo')}
              description={t('form.allowUploaderInfoHelp')}
              {...form.getInputProps('allowUploaderInfo', { type: 'checkbox' })}
            />

            <Switch
              label={t('form.allowUploadOptions')}
              description={t('form.allowUploadOptionsHelp')}
              {...form.getInputProps('allowUploadOptions', { type: 'checkbox' })}
            />

            <MultiSelect
              label={t('form.autoTags')}
              description={t('form.autoTagsHelp')}
              placeholder={t('form.autoTagsPlaceholder')}
              leftSection={<IconTag size='1rem' />}
              data={(userTags ?? []).map((tag) => ({ value: tag.id, label: tag.name }))}
              searchable
              clearable
              {...form.getInputProps('tagIds')}
            />

            <Switch
              label={t('form.enabled')}
              description={t('form.enabledHelp')}
              {...form.getInputProps('enabled', { type: 'checkbox' })}
            />

            <Select
              label={t('form.discordPreview.label')}
              description={t('form.discordPreview.description')}
              data={[
                { value: 'default', label: t('form.discordPreview.options.default') },
                { value: 'components', label: t('form.discordPreview.options.components') },
                { value: 'none', label: t('form.discordPreview.options.none') },
              ]}
              value={form.values.discordPreviewMode}
              onChange={(value) =>
                form.setFieldValue(
                  'discordPreviewMode',
                  (value as DiscordFileRequestPreviewMode | null) ?? 'default',
                )
              }
              allowDeselect={false}
            />

            {form.values.discordPreviewMode === 'components' ? (
              <DiscordComponentEmbedBuilder
                key={editing?.id ?? 'new'}
                value={form.values.discordComponentEmbed}
                context='url'
                showEnabledToggle={false}
                onChange={(value) => form.setFieldValue('discordComponentEmbed', { ...value, enabled: true })}
              />
            ) : null}

            <Divider />

            <Button
              type='submit'
              variant='outline'
              fullWidth
              loading={form.submitting}
              leftSection={editing ? <IconPencil size='1rem' /> : <IconPlus size='1rem' />}
            >
              {t(editing ? 'form.save' : 'form.create')}
            </Button>
          </Stack>
        </form>
      </Modal>

      <Modal
        opened={!!qrTarget}
        onClose={() => setQrTarget(null)}
        title={t('qrCodeTitle', { name: qrTarget?.name })}
        centered
      >
        {qrTarget && (
          <Stack align='center' gap='sm'>
            <Image src={qrTarget.dataUrl} alt={qrTarget.name} w={240} h={240} radius='sm' />
            <Text size='xs' c='dimmed' ta='center' style={{ wordBreak: 'break-all' }}>
              {qrTarget.url}
            </Text>
            <CopyButton value={qrTarget.url}>
              {({ copied, copy }) => (
                <Button
                  variant='outline'
                  leftSection={copied ? <IconCheck size='1rem' /> : <IconClipboardCopy size='1rem' />}
                  onClick={copy}
                >
                  {t(copied ? 'copied' : 'copy')}
                </Button>
              )}
            </CopyButton>
          </Stack>
        )}
      </Modal>

      <Group>
        <Title>{t('title')}</Title>

        <Button
          variant='outline'
          size='compact-sm'
          leftSection={<IconPlus size='1rem' />}
          onClick={() => openCreate()}
        >
          {t('create')}
        </Button>
      </Group>
      <Text c='dimmed' size='sm' mt={4} mb='md'>
        {t('description')}
      </Text>

      {error ? (
        <Alert color='red' title={t('loadError')}>
          {error.message}
        </Alert>
      ) : isLoading ? (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }}>
          <Skeleton h={190} />
          <Skeleton h={190} />
        </SimpleGrid>
      ) : data?.length ? (
        (() => {
          const query = searchQuery.trim().toLowerCase();
          const filtered = data.filter((request) => {
            const expired = !!request.expiresAt && new Date(request.expiresAt) <= now;
            const full =
              (request.maxFiles !== null && request.receivedFiles >= request.maxFiles) ||
              (request.closeAtBytes !== null && request.receivedBytes >= request.closeAtBytes);
            const status =
              request.enabled && !expired && !full ? 'open' : expired ? 'expired' : full ? 'full' : 'closed';
            if (statusFilter !== 'all' && status !== statusFilter) return false;
            if (!query) return true;
            return (
              request.name.toLowerCase().includes(query) ||
              (request.vanity ?? '').toLowerCase().includes(query) ||
              (request.folderName ?? '').toLowerCase().includes(query) ||
              request.route.toLowerCase().includes(query)
            );
          });

          return (
            <>
              <Group justify='space-between' mb='md' gap='sm' wrap='wrap'>
                <TextInput
                  placeholder={t('searchPlaceholder')}
                  leftSection={<IconSearch size='1rem' />}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.currentTarget.value)}
                  style={{ flex: '1 1 240px', maxWidth: 360 }}
                />
                <SegmentedControl
                  value={statusFilter}
                  onChange={setStatusFilter}
                  data={[
                    { value: 'all', label: t('filterAll') },
                    { value: 'open', label: t('status.open') },
                    { value: 'closed', label: t('status.closed') },
                    { value: 'expired', label: t('status.expired') },
                    { value: 'full', label: t('status.full') },
                  ]}
                />
              </Group>

              {filtered.length ? (
                <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }}>
                  {filtered.map((request) => {
                    const expired = !!request.expiresAt && new Date(request.expiresAt) <= now;
                    const full =
                      (request.maxFiles !== null && request.receivedFiles >= request.maxFiles) ||
                      (request.closeAtBytes !== null && request.receivedBytes >= request.closeAtBytes);
                    const open = request.enabled && !expired && !full;
                    const url = `${window.location.origin}${request.route}/${request.vanity ?? request.id}`;
                    const closingRules = [
                      request.maxFiles !== null
                        ? t('card.closesAfterFiles', { count: request.maxFiles })
                        : null,
                      request.closeAtBytes !== null
                        ? t('card.closesAfterSize', { size: bytes(request.closeAtBytes) })
                        : null,
                      request.expiresAt
                        ? t('card.closesAt', { date: new Date(request.expiresAt).toLocaleString() })
                        : null,
                    ].filter(Boolean);
                    return (
                      <Paper
                        withBorder
                        p='sm'
                        key={request.id}
                        style={{ cursor: request.receivedFiles > 0 ? 'pointer' : undefined }}
                        onClick={() => {
                          if (request.receivedFiles > 0) {
                            setViewing(request);
                            setFilesPage(1);
                          }
                        }}
                      >
                        <Group justify='space-between' align='flex-start' wrap='nowrap'>
                          <div style={{ minWidth: 0 }}>
                            <Group gap='xs'>
                              <Text fw={700} truncate>
                                {request.name}
                              </Text>
                              <Badge color={open ? 'green' : 'gray'} variant='light'>
                                {t(
                                  open
                                    ? 'status.open'
                                    : expired
                                      ? 'status.expired'
                                      : full
                                        ? 'status.full'
                                        : 'status.closed',
                                )}
                              </Badge>
                            </Group>
                            {request.description && (
                              <Text c='dimmed' size='sm' lineClamp={1} mt={4}>
                                {request.description}
                              </Text>
                            )}
                          </div>
                          <Group gap={4} wrap='nowrap' onClick={(e) => e.stopPropagation()}>
                            <Tooltip label={t(request.enabled ? 'pause' : 'resume')}>
                              <ActionIcon
                                variant='subtle'
                                color={request.enabled ? 'yellow' : 'green'}
                                loading={togglingId === request.id}
                                onClick={() => void toggleEnabled(request)}
                                aria-label={t(request.enabled ? 'pause' : 'resume')}
                              >
                                {request.enabled ? (
                                  <IconPlayerPause size='1rem' />
                                ) : (
                                  <IconPlayerPlay size='1rem' />
                                )}
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label={t('qrCode')}>
                              <ActionIcon
                                variant='subtle'
                                onClick={() => void openQr(request, url)}
                                aria-label={t('qrCode')}
                              >
                                <IconQrcode size='1rem' />
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label={t('openLink')}>
                              <ActionIcon
                                component='a'
                                href={url}
                                target='_blank'
                                rel='noreferrer'
                                variant='subtle'
                                aria-label={t('openLink')}
                              >
                                <IconExternalLink size='1rem' />
                              </ActionIcon>
                            </Tooltip>
                            <CopyButton value={url}>
                              {({ copied, copy }) => (
                                <Tooltip label={t(copied ? 'copied' : 'copy')}>
                                  <ActionIcon variant='subtle' onClick={copy} aria-label={t('copy')}>
                                    {copied ? <IconCheck size='1rem' /> : <IconClipboardCopy size='1rem' />}
                                  </ActionIcon>
                                </Tooltip>
                              )}
                            </CopyButton>
                            <Tooltip label={t('edit')}>
                              <ActionIcon
                                variant='subtle'
                                onClick={() => openEdit(request)}
                                aria-label={t('edit')}
                              >
                                <IconEdit size='1rem' />
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label={t('delete.button')}>
                              <ActionIcon
                                color='red'
                                variant='subtle'
                                onClick={() => remove(request)}
                                aria-label={t('delete.button')}
                              >
                                <IconTrash size='1rem' />
                              </ActionIcon>
                            </Tooltip>
                          </Group>
                        </Group>

                        <SimpleGrid cols={2} mt='sm' spacing='xs'>
                          <div>
                            <Text c='dimmed' size='xs'>
                              {t('receivedFiles')}
                            </Text>
                            <Text fw={600}>
                              {request.receivedFiles}
                              {request.maxFiles ? ` / ${request.maxFiles}` : ''}
                            </Text>
                          </div>
                          <div>
                            <Text c='dimmed' size='xs'>
                              {t('receivedSize')}
                            </Text>
                            <Text fw={600}>
                              {bytes(request.receivedBytes)}
                              {request.maxBytes || request.closeAtBytes
                                ? ` / ${bytes((request.maxBytes ?? request.closeAtBytes)!)}`
                                : ''}
                            </Text>
                          </div>
                          <div>
                            <Text c='dimmed' size='xs'>
                              {t('destination')}
                            </Text>
                            <Text size='sm'>{request.folderName ?? t('form.rootFolder')}</Text>
                          </div>
                          <div>
                            <Text c='dimmed' size='xs'>
                              {t('protection')}
                            </Text>
                            <Text size='sm'>
                              {request.passwordProtected ? t('passwordProtected') : t('linkOnly')}
                            </Text>
                          </div>
                        </SimpleGrid>
                        <Divider my='sm' />
                        <Group gap={6} wrap='nowrap' align='flex-start'>
                          <IconClock size='0.9rem' style={{ flex: '0 0 auto', marginTop: 2 }} />
                          <Text c='dimmed' size='xs' lineClamp={2}>
                            {closingRules.length
                              ? closingRules.join(` ${t('card.or')} `)
                              : t('card.manualClose')}
                          </Text>
                        </Group>
                      </Paper>
                    );
                  })}
                </SimpleGrid>
              ) : (
                <Stack align='center' py={40} gap='xs'>
                  <Text c='dimmed'>{t('noMatches')}</Text>
                  <Button
                    variant='subtle'
                    size='compact-sm'
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                    }}
                  >
                    {t('clearFilters')}
                  </Button>
                </Stack>
              )}
            </>
          );
        })()
      ) : (
        <Stack align='center' py={60} gap='xs'>
          <IconFileArrowRight size='2.5rem' stroke={1.5} />
          <Text fw={700}>{t('empty.title')}</Text>
          <Text c='dimmed' ta='center' maw={460}>
            {t('empty.description')}
          </Text>
          <Button mt='sm' leftSection={<IconPlus size='1rem' />} onClick={() => openCreate()}>
            {t('create')}
          </Button>
        </Stack>
      )}
    </>
  );
}
