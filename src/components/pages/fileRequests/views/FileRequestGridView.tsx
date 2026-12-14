import { Center, Group, Paper, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconFileArrowRight } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import FileRequestCard from '../FileRequestCard';
import type { FileRequest } from '../types';

export default function FileRequestGridView({
  requests,
  isLoading,
  now,
  onEdit,
  onViewFiles,
  onShowQr,
}: {
  requests: FileRequest[];
  isLoading: boolean;
  now: Date;
  onEdit: (request: FileRequest) => void;
  onViewFiles: (request: FileRequest) => void;
  onShowQr: (request: FileRequest) => void;
}) {
  const { t } = useTranslation('fileRequests');

  if (isLoading) {
    return (
      <SimpleGrid my='sm' spacing='md' cols={{ base: 1, md: 2, lg: 4 }} pos='relative'>
        {[...Array(4)].map((_, i) => (
          <Skeleton key={i} height={150} animate />
        ))}
      </SimpleGrid>
    );
  }

  if (!requests.length) {
    return (
      <Paper withBorder p='sm' my='sm'>
        <Center>
          <Stack>
            <Group>
              <IconFileArrowRight size='2rem' />
              <Title order={2}>{t('empty.title')}</Title>
            </Group>
            <Text size='sm' c='dimmed'>
              {t('empty.description')}
            </Text>
          </Stack>
        </Center>
      </Paper>
    );
  }

  return (
    <SimpleGrid my='sm' spacing='md' cols={{ base: 1, md: 2, lg: 4 }} pos='relative'>
      {requests.map((request) => (
        <FileRequestCard
          key={request.id}
          request={request}
          now={now}
          onEdit={onEdit}
          onViewFiles={onViewFiles}
          onShowQr={onShowQr}
        />
      ))}
    </SimpleGrid>
  );
}
