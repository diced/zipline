import { FolderHierarchyItem } from '@/lib/folderHierarchy';
import { Combobox, ScrollArea, Text } from '@mantine/core';

export default function FolderComboboxOptions({
  folderOptions,
  searchValue,
  additionalOptions,
}: {
  folderOptions: FolderHierarchyItem[];
  searchValue: string;
  additionalOptions?: React.ReactNode;
}) {
  return (
    <Combobox.Options>
      <ScrollArea.Autosize mah={200} type='scroll'>
        {additionalOptions}
        {folderOptions
          .filter((f) => f.path.toLowerCase().includes(searchValue.toLowerCase().trim()))
          .map((f) => (
            <Combobox.Option value={f.id} key={f.id}>
              <Text size='sm' style={{ paddingLeft: f.depth * 12 }}>
                {f.depth > 0 ? '└ ' : ''}
                {f.name}
              </Text>
            </Combobox.Option>
          ))}
      </ScrollArea.Autosize>
    </Combobox.Options>
  );
}
