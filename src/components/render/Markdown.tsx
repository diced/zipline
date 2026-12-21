import { Box, Paper, Typography } from '@mantine/core';
import MarkdownRenderer, { type MarkdownToJSX, RuleType } from 'markdown-to-jsx/react';
import HighlightCode from './code/HighlightCode';

const options: MarkdownToJSX.Options = {
  forceBlock: true,
  wrapper: null,
  disableParsingRawHTML: true,
  disableFrontmatter: true,
  overrides: {
    a: { props: { target: '_blank' } },
    input: { props: { disabled: true } },
  },
  renderRule(next, node, _, state) {
    if (node.type !== RuleType.codeBlock) return next();
    return <HighlightCode key={state.key} code={node.text} language={node.lang || 'text'} />;
  },
};

export default function Markdown({ md, unframed }: { md: string; unframed?: boolean }) {
  const Container = unframed ? Box : Paper;

  return (
    <Container {...(!unframed && { withBorder: true })} p='md'>
      <Typography>
        <MarkdownRenderer options={options}>{md}</MarkdownRenderer>
      </Typography>
    </Container>
  );
}
