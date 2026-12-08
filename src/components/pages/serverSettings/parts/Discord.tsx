import type { Response } from '@/lib/api/response';
import {
  Button,
  Collapse,
  ColorInput,
  LoadingOverlay,
  Paper,
  SimpleGrid,
  Switch,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { settingsOnSubmit } from '../settingsOnSubmit';
import useServerSettings from '../useServerSettings';

type DiscordEmbed = Record<string, any>;
type DiscordNotificationPrefix = 'discordOnUpload' | 'discordOnShorten' | 'discordOnFileRequest';

export default function Discord() {
  const { data, isLoading } = useServerSettings();

  return (
    <>
      <LoadingOverlay visible={isLoading} />
      {data ? <Form data={data} isLoading={isLoading} /> : null}
    </>
  );
}

function DiscordNotificationSection({
  title,
  prefix,
  data,
  isLoading,
  includeMediaSwitches = false,
}: {
  title: string;
  prefix: DiscordNotificationPrefix;
  data: Response['/api/server/settings'];
  isLoading: boolean;
  includeMediaSwitches?: boolean;
}) {
  const navigate = useNavigate();
  const { t } = useTranslation(['serverSettings', 'common']);
  const settings = data.settings as Record<string, any>;
  const embed = settings[`${prefix}Embed`] as DiscordEmbed | null;

  const form = useForm({
    initialValues: {
      [`${prefix}WebhookUrl`]: settings[`${prefix}WebhookUrl`] ?? '',
      [`${prefix}Username`]: settings[`${prefix}Username`] ?? '',
      [`${prefix}AvatarUrl`]: settings[`${prefix}AvatarUrl`] ?? '',
      [`${prefix}Content`]: settings[`${prefix}Content`] ?? '',

      [`${prefix}Embed`]: Boolean(embed),
      [`${prefix}EmbedTitle`]: embed?.title || '',
      [`${prefix}EmbedDescription`]: embed?.description || '',
      [`${prefix}EmbedFooter`]: embed?.footer || '',
      [`${prefix}EmbedColor`]: embed?.color || '',
      ...(includeMediaSwitches
        ? {
            [`${prefix}EmbedThumbnail`]: !!embed?.thumbnail,
            [`${prefix}EmbedImageOrVideo`]: !!embed?.imageOrVideo,
          }
        : {}),
      [`${prefix}EmbedTimestamp`]: !!embed?.timestamp,
      [`${prefix}EmbedUrl`]: !!embed?.url,
    },
    enhanceGetInputProps: (payload) => ({
      disabled: data.tampered.includes(payload.field) || false,
    }),
  });

  const onSubmit = async (values: Record<string, any>) => {
    const sendValues: Record<string, any> = {
      [`${prefix}WebhookUrl`]:
        values[`${prefix}WebhookUrl`]?.trim() === '' ? null : values[`${prefix}WebhookUrl`]?.trim(),
      [`${prefix}Username`]:
        values[`${prefix}Username`]?.trim() === '' ? null : values[`${prefix}Username`]?.trim(),
      [`${prefix}AvatarUrl`]:
        values[`${prefix}AvatarUrl`]?.trim() === '' ? null : values[`${prefix}AvatarUrl`]?.trim(),
      [`${prefix}Content`]:
        values[`${prefix}Content`]?.trim() === '' ? null : values[`${prefix}Content`]?.trim(),
    };

    if (!values[`${prefix}Embed`]) {
      sendValues[`${prefix}Embed`] = null;
    } else {
      sendValues[`${prefix}Embed`] = {
        title: values[`${prefix}EmbedTitle`]?.trim() === '' ? null : values[`${prefix}EmbedTitle`]?.trim(),
        description:
          values[`${prefix}EmbedDescription`]?.trim() === ''
            ? null
            : values[`${prefix}EmbedDescription`]?.trim(),
        footer: values[`${prefix}EmbedFooter`]?.trim() === '' ? null : values[`${prefix}EmbedFooter`]?.trim(),
        color: values[`${prefix}EmbedColor`]?.trim() === '' ? null : values[`${prefix}EmbedColor`]?.trim(),
        ...(includeMediaSwitches
          ? {
              thumbnail: values[`${prefix}EmbedThumbnail`],
              imageOrVideo: values[`${prefix}EmbedImageOrVideo`],
            }
          : {}),
        timestamp: values[`${prefix}EmbedTimestamp`],
        url: values[`${prefix}EmbedUrl`],
      };
    }

    return settingsOnSubmit(navigate, form)(sendValues);
  };

  return (
    <Paper withBorder p='sm'>
      <Title order={3}>{title}</Title>

      <form onSubmit={form.onSubmit(onSubmit)}>
        <TextInput
          mt='md'
          label={t('discord.notification.webhookUrl.label')}
          description={t('discord.notification.webhookUrl.description')}
          placeholder='https://discord.com/api/webhooks/...'
          {...form.getInputProps(`${prefix}WebhookUrl`)}
        />

        <SimpleGrid mt='md' cols={{ base: 1, md: 2 }} spacing='lg'>
          <TextInput
            label={t('discord.notification.username.label')}
            description={t('discord.notification.username.description')}
            {...form.getInputProps(`${prefix}Username`)}
          />

          <TextInput
            label={t('discord.notification.avatarUrl.label')}
            description={t('discord.notification.avatarUrl.description')}
            placeholder='https://example.com/avatar.png'
            {...form.getInputProps(`${prefix}AvatarUrl`)}
          />
        </SimpleGrid>

        <Textarea
          mt='md'
          label={t('discord.notification.content.label')}
          description={t('discord.notification.content.description')}
          minRows={1}
          maxRows={7}
          {...form.getInputProps(`${prefix}Content`)}
        />

        <Switch
          mt='md'
          label={t('discord.notification.embed.label')}
          description={t('discord.notification.embed.description')}
          {...form.getInputProps(`${prefix}Embed`, { type: 'checkbox' })}
        />

        <Collapse expanded={Boolean(form.values[`${prefix}Embed`])}>
          <Paper withBorder p='sm' mt='md'>
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing='lg'>
              <TextInput
                label={t('discord.embed.title.label')}
                description={t('discord.embed.title.description')}
                {...form.getInputProps(`${prefix}EmbedTitle`)}
              />

              <TextInput
                label={t('discord.embed.description.label')}
                description={t('discord.embed.description.description')}
                {...form.getInputProps(`${prefix}EmbedDescription`)}
              />

              <TextInput
                label={t('discord.embed.footer.label')}
                description={t('discord.embed.footer.description')}
                {...form.getInputProps(`${prefix}EmbedFooter`)}
              />

              <ColorInput
                label={t('discord.embed.color.label')}
                description={t('discord.embed.color.description')}
                {...form.getInputProps(`${prefix}EmbedColor`)}
              />

              {includeMediaSwitches && (
                <>
                  <Switch
                    label={t('discord.embed.thumbnail.label')}
                    description={t('discord.embed.thumbnail.description')}
                    {...form.getInputProps(`${prefix}EmbedThumbnail`, { type: 'checkbox' })}
                  />

                  <Switch
                    label={t('discord.embed.imageOrVideo.label')}
                    description={t('discord.embed.imageOrVideo.description')}
                    {...form.getInputProps(`${prefix}EmbedImageOrVideo`, { type: 'checkbox' })}
                  />
                </>
              )}

              <Switch
                label={t('discord.embed.timestamp.label')}
                description={t('discord.embed.timestamp.description')}
                {...form.getInputProps(`${prefix}EmbedTimestamp`, { type: 'checkbox' })}
              />

              <Switch
                label={t('discord.embed.url.label')}
                description={t('discord.embed.url.description')}
                {...form.getInputProps(`${prefix}EmbedUrl`, { type: 'checkbox' })}
              />
            </SimpleGrid>
          </Paper>
        </Collapse>

        <Button type='submit' mt='md' loading={isLoading} leftSection={<IconDeviceFloppy size='1rem' />}>
          {t('common:actions.save')}
        </Button>
      </form>
    </Paper>
  );
}

function Form({ data, isLoading }: { data: Response['/api/server/settings']; isLoading: boolean }) {
  const navigate = useNavigate();
  const { t } = useTranslation(['serverSettings', 'common']);

  const formMain = useForm({
    initialValues: {
      discordWebhookUrl: data.settings.discordWebhookUrl,
      discordUsername: data.settings.discordUsername,
      discordAvatarUrl: data.settings.discordAvatarUrl,
    },
  });

  const onSubmitMain = async (values: typeof formMain.values) => {
    const sendValues: Record<string, any> = {};

    sendValues.discordWebhookUrl =
      values.discordWebhookUrl?.trim() === '' ? null : values.discordWebhookUrl?.trim();
    sendValues.discordUsername =
      values.discordUsername?.trim() === '' ? null : values.discordUsername?.trim();
    sendValues.discordAvatarUrl =
      values.discordAvatarUrl?.trim() === '' ? null : values.discordAvatarUrl?.trim();

    return settingsOnSubmit(navigate, formMain)(sendValues);
  };

  return (
    <>
      <form onSubmit={formMain.onSubmit(onSubmitMain)}>
        <TextInput
          label={t('discord.main.webhookUrl.label')}
          description={t('discord.main.webhookUrl.description')}
          placeholder='https://discord.com/api/webhooks/...'
          {...formMain.getInputProps('discordWebhookUrl')}
        />

        <SimpleGrid mt='md' cols={{ base: 1, md: 2 }} spacing='lg'>
          <TextInput
            label={t('discord.main.username.label')}
            description={t('discord.main.username.description')}
            {...formMain.getInputProps('discordUsername')}
          />

          <TextInput
            label={t('discord.main.avatarUrl.label')}
            description={t('discord.main.avatarUrl.description')}
            placeholder='https://example.com/avatar.png'
            {...formMain.getInputProps('discordAvatarUrl')}
          />
        </SimpleGrid>

        <Button type='submit' mt='md' loading={isLoading} leftSection={<IconDeviceFloppy size='1rem' />}>
          {t('common:actions.save')}
        </Button>
      </form>

      <SimpleGrid mt='md' cols={{ base: 1, md: 2 }} spacing='lg'>
        <DiscordNotificationSection
          title={t('discord.onUpload.title')}
          prefix='discordOnUpload'
          data={data}
          isLoading={isLoading}
          includeMediaSwitches
        />

        <DiscordNotificationSection
          title={t('discord.onShorten.title')}
          prefix='discordOnShorten'
          data={data}
          isLoading={isLoading}
        />

        <DiscordNotificationSection
          title={t('discord.onFileRequest.title')}
          prefix='discordOnFileRequest'
          data={data}
          isLoading={isLoading}
          includeMediaSwitches
        />
      </SimpleGrid>
    </>
  );
}
