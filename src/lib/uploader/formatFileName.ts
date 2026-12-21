import { randomUUID } from 'crypto';
import dayjs from 'dayjs';
import { config } from '../config';
import { Config } from '../config/validate';
import { getExtension, getFileStem, sanitizeFilename } from '../fs';
import { randomCharacters } from '../random';
import { randomWords } from './randomWords';

export function formatFileName(
  nameFormat: Config['files']['defaultFormat'],
  originalName?: string,
  dateIncrement?: number,
) {
  switch (nameFormat) {
    case 'random':
      return randomCharacters(config.files.length);
    case 'date': {
      const date = dayjs().format(config.files.defaultDateFormat);
      if (!dateIncrement) return date;
      const stem = config.files.extensionlessUrls ? getFileStem(date) : date;
      return `${stem}-${dateIncrement}${date.slice(stem.length)}`;
    }
    case 'uuid':
      return randomUUID({ disableEntropyCache: true });
    case 'name':
      if (!originalName) return null;

      const sanitized = sanitizeFilename(originalName);
      if (!sanitized) return null;

      return sanitized.slice(0, sanitized.length - getExtension(sanitized).length);
    case 'random-words':
    case 'gfycat':
      return randomWords(config.files.randomWordsNumAdjectives, config.files.randomWordsSeparator);
    default:
      return randomCharacters(config.files.length);
  }
}
