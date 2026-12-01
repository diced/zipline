import DiscordComponentEmbedBuilder from '@/components/DiscordComponentEmbedBuilder';
import FolderComboboxOptions from '@/components/folders/FolderComboboxOptions';
import type { Response } from '@/lib/api/response';
import { useFolders } from '@/lib/client/hooks/useFolders';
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
  Button,
  Collapse,
  Combobox,
  Divider,
  Group,
  InputBase,
  Modal,
  MultiSelect,
  NumberInput,
  PasswordInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  useCombobox,
} from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import {
  IconClock,
  IconDatabase,
  IconFiles,
  IconFilter,
  IconFolderPlus,
  IconKey,
  IconLink,
  IconPencil,
  IconPlus,
  IconTag,
  IconTextCaption,
} from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import { mutateFileRequests } from '../actions';
import type { FileRequest } from '../types';

const sizeUnits = {
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
} as const;

const MAX_SAFE_BYTES = Number.MAX_SAFE_INTEGER;

type SizeUnit = keyof typeof sizeUnits;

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
  expiresAt: Date | string | null;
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

function editableSize(value: number | null): { amount: number | string; unit: SizeUnit } {
  if (!value) return { amount: '', unit: 'MB' };
  const unit =
    (Object.entries(sizeUnits) as [SizeUnit, number][])
      .reverse()
      .find(([, multiplier]) => value >= multiplier)?.[0] ?? 'KB';
  return { amount: Number((value / sizeUnits[unit]).toFixed(2)), unit };
}

function buildInitialValues(editing: FileRequest | null, initialFolderId: string | null): FormValues {
  if (!editing) {
    return {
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
      folderId: initialFolderId,
    };
  }

  const storageLimit = editableSize(editing.maxBytes);
  const closeSize = editableSize(editing.closeAtBytes);

  return {
    name: editing.name,
    route: editing.route ?? DEFAULT_FILE_REQUEST_ROUTE,
    vanity: editing.vanity ?? '',
    description: editing.description ?? '',
    enabled: editing.enabled,
    showReceivedFiles: editing.showReceivedFiles,
    allowUploaderInfo: editing.allowUploaderInfo,
    allowUploadOptions: editing.allowUploadOptions ?? true,
    discordPreviewMode: editing.discordPreviewMode ?? 'default',
    discordComponentEmbed: editing.discordComponentEmbed ?? defaultDiscordFileRequestComponentEmbed(),
    tagIds: editing.tagIds ?? [],
    password: '',
    removePassword: false,
    expiresEnabled: editing.expiresAt !== null,
    expiresAt: editing.expiresAt ? new Date(editing.expiresAt) : null,
    maxFilesEnabled: editing.maxFiles !== null,
    maxFiles: editing.maxFiles ?? '',
    storageLimitEnabled: editing.maxBytes !== null,
    storageLimit: storageLimit.amount,
    storageLimitUnit: storageLimit.unit,
    closeSizeEnabled: editing.closeAtBytes !== null,
    closeSize: closeSize.amount,
    closeSizeUnit: closeSize.unit,
    allowedTypes: editing.allowedTypes,
    folderId: editing.folderId,
  };
}

export default function FileRequestModal({
  opened,
  editing,
  initialFolderId,
  onClose,
}: {
  opened: boolean;
  editing: FileRequest | null;
  initialFolderId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('fileRequests');

  return (
    <Modal
      size='xl'
      centered
      opened={opened}
      onClose={onClose}
      title={editing ? t('form.editTitle') : t('form.createTitle')}
    >
      {opened ? (
        <FileRequestForm
          key={editing ? editing.id : (initialFolderId ?? 'new')}
          editing={editing}
          initialFolderId={initialFolderId}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

function FileRequestForm({
  editing,
  initialFolderId,
  onClose,
}: {
  editing: FileRequest | null;
  initialFolderId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('fileRequests');
  const { data: folders } = useFolders();
  const { data: userTags } = useSWR<Extract<Response['/api/user/tags'], any[]>>('/api/user/tags');
  const [now] = useState(() => new Date());

  const folderCombobox = useCombobox();
  const [folderSearch, setFolderSearch] = useState('');
  const [isSearchingFolder, setIsSearchingFolder] = useState(false);

  const folderOptions = useMemo(() => {
    if (!folders) return [];
    return buildFolderHierarchy(folders);
  }, [folders]);

  const form = useForm<FormValues>({
    initialValues: buildInitialValues(editing, initialFolderId),
    validate: {
      name: (value) => (value.trim() ? null : t('form.nameRequired')),
      route: (value) => (isValidFileRequestRoute(value) ? null : t('form.routeInvalid')),
      vanity: (value) => {
        const trimmed = value.trim();
        return !trimmed || isValidFileRequestVanity(trimmed) ? null : t('form.vanityInvalid');
      },
      maxFiles: (value, values) => {
        if (!values.maxFilesEnabled) return null;
        if (value === '') return t('form.limitRequired');
        const num = Number(value);
        if (!Number.isInteger(num) || num < 1 || num > 1000) return t('form.maxFilesRange');
        return null;
      },
      storageLimit: (value, values) => {
        if (!values.storageLimitEnabled) return null;
        if (value === '') return t('form.limitRequired');
        const total = Math.round(Number(value) * sizeUnits[values.storageLimitUnit]);
        if (!Number.isFinite(total) || total < 1 || total > MAX_SAFE_BYTES) return t('form.sizeTooLarge');
        return null;
      },
      closeSize: (value, values) => {
        if (!values.closeSizeEnabled) return null;
        if (value === '') return t('form.limitRequired');
        const closeBytes = Math.round(Number(value) * sizeUnits[values.closeSizeUnit]);
        if (!Number.isFinite(closeBytes) || closeBytes < 1 || closeBytes > MAX_SAFE_BYTES)
          return t('form.sizeTooLarge');
        if (
          values.storageLimitEnabled &&
          values.storageLimit !== '' &&
          closeBytes > Math.round(Number(values.storageLimit) * sizeUnits[values.storageLimitUnit])
        )
          return t('form.closeSizeAboveLimit');
        return null;
      },
      expiresAt: (value, values) => {
        if (!values.expiresEnabled) return null;
        if (value === null || value === '') return t('form.expirationRequired');
        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) return t('form.expirationRequired');
        const unchanged =
          editing?.expiresAt !== null &&
          editing?.expiresAt !== undefined &&
          parsed.getTime() === new Date(editing.expiresAt).getTime();
        if (!unchanged && parsed <= new Date()) return t('form.expirationFuture');
        return null;
      },
    },
  });

  const selectedFolderLabel = useMemo(() => {
    if (!form.values.folderId) return t('form.rootFolder');
    const selected = folderOptions.find((f) => f.id === form.values.folderId);
    if (selected) return selected.path;
    if (editing && editing.folderId === form.values.folderId && editing.folderName) return editing.folderName;
    return t('form.rootFolder');
  }, [form.values.folderId, folderOptions, editing, t]);

  const submit = form.onSubmit(async (values) => {
    const expiresDate = values.expiresAt ? new Date(values.expiresAt) : null;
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
      expiresAt:
        values.expiresEnabled && expiresDate && !Number.isNaN(expiresDate.getTime())
          ? expiresDate.toISOString()
          : null,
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
    const { error } = await fetchApi(route, editing ? 'PATCH' : 'POST', payload);
    if (error) {
      notifications.show({
        title: t('notifications.saveFailed'),
        message: error.error,
        color: 'red',
      });
      return;
    }

    notifications.show({
      message: t(editing ? 'notifications.updated' : 'notifications.created'),
      color: 'green',
    });
    onClose();
    await mutateFileRequests();
  });

  return (
    <form onSubmit={submit}>
      <Stack gap='md'>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing='md'>
          <TextInput
            withAsterisk
            label={t('form.name')}
            placeholder={t('form.namePlaceholder')}
            leftSection={<IconTextCaption size='1rem' />}
            {...form.getInputProps('name')}
          />

          <Combobox
            store={folderCombobox}
            withinPortal={false}
            onOptionSubmit={(value) => {
              form.setFieldValue('folderId', value === '__root__' ? null : value);
              setIsSearchingFolder(false);
              setFolderSearch('');
              folderCombobox.closeDropdown();
            }}
          >
            <Combobox.Target>
              <InputBase
                label={t('form.folder')}
                description={t('form.folderHelp')}
                rightSection={<Combobox.Chevron />}
                leftSection={<IconFolderPlus size='1rem' />}
                value={isSearchingFolder ? folderSearch : selectedFolderLabel}
                onChange={(event) => {
                  folderCombobox.openDropdown();
                  folderCombobox.updateSelectedOptionIndex();
                  setIsSearchingFolder(true);
                  setFolderSearch(event.currentTarget.value);
                }}
                onClick={() => {
                  folderCombobox.openDropdown();
                  setIsSearchingFolder(true);
                  setFolderSearch('');
                }}
                onFocus={() => {
                  folderCombobox.openDropdown();
                  setIsSearchingFolder(true);
                  setFolderSearch('');
                }}
                onBlur={() => {
                  folderCombobox.closeDropdown();
                  setIsSearchingFolder(false);
                  setFolderSearch('');
                }}
                placeholder={t('form.rootFolder')}
                rightSectionPointerEvents='none'
              />
            </Combobox.Target>

            <Combobox.Dropdown>
              <FolderComboboxOptions
                folderOptions={folderOptions}
                searchValue={folderSearch}
                additionalOptions={<Combobox.Option value='__root__'>{t('form.rootFolder')}</Combobox.Option>}
              />
            </Combobox.Dropdown>
          </Combobox>
        </SimpleGrid>

        <div>
          <Group gap='xs' align='flex-start' wrap='nowrap'>
            <TextInput
              label={t('form.route')}
              placeholder={t('form.routePlaceholder')}
              leftSection={<IconLink size='1rem' />}
              w={180}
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

        <Divider />

        <div>
          <Text c='dimmed' size='sm'>
            <b>{t('form.sections.limits')}</b>
          </Text>
          <Text c='dimmed' size='xs'>
            {t('form.sections.limitsHelp')}
          </Text>
        </div>

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing='md'>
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
                  max={Math.floor(MAX_SAFE_BYTES / sizeUnits[form.values.storageLimitUnit])}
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
                  max={Math.floor(MAX_SAFE_BYTES / sizeUnits[form.values.closeSizeUnit])}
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
        </SimpleGrid>

        <Divider />

        <Text c='dimmed' size='sm'>
          <b>{t('form.sections.access')}</b>
        </Text>

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing='md'>
          <TagsInput
            label={t('form.allowedTypes')}
            description={t('form.allowedTypesHelp')}
            placeholder={t('form.allowedTypesPlaceholder')}
            leftSection={<IconFilter size='1rem' />}
            splitChars={[',', ' ']}
            clearable
            {...form.getInputProps('allowedTypes')}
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

          <div>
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
                mt='xs'
                label={t('form.removePassword')}
                {...form.getInputProps('removePassword', { type: 'checkbox' })}
              />
            )}
          </div>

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
        </SimpleGrid>

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing='md'>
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

          <Switch
            label={t('form.enabled')}
            description={t('form.enabledHelp')}
            {...form.getInputProps('enabled', { type: 'checkbox' })}
          />
        </SimpleGrid>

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
  );
}
