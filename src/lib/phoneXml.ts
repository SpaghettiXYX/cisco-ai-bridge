export interface XmlMenuItem {
  name: string;
  url: string;
}

const esc = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function menuXml(title: string, prompt: string, items: XmlMenuItem[]): string {
  const rows = items
    .map((item) =>
      [
        '  <MenuItem>',
        `    <Name>${esc(item.name)}</Name>`,
        `    <URL>${esc(item.url)}</URL>`,
        '  </MenuItem>',
      ].join('\n'),
    )
    .join('\n');

  return [
    '<CiscoIPPhoneMenu>',
    `  <Title>${esc(title)}</Title>`,
    `  <Prompt>${esc(prompt)}</Prompt>`,
    rows,
    '</CiscoIPPhoneMenu>',
  ].join('\n');
}

export function textXml(title: string, prompt: string, text: string): string {
  return [
    '<CiscoIPPhoneText>',
    `  <Title>${esc(title)}</Title>`,
    `  <Prompt>${esc(prompt)}</Prompt>`,
    `  <Text>${esc(text)}</Text>`,
    '</CiscoIPPhoneText>',
  ].join('\n');
}

export function inputXml(
  title: string,
  prompt: string,
  label: string,
  value: string,
): string {
  return [
    '<CiscoIPPhoneInput>',
    `  <Title>${esc(title)}</Title>`,
    `  <Prompt>${esc(prompt)}</Prompt>`,
    '  <InputItem>',
    `    <DisplayName>${esc(label)}</DisplayName>`,
    '    <QueryStringParam>ext</QueryStringParam>',
    '    <InputFlags>N</InputFlags>',
    `    <DefaultValue>${esc(value)}</DefaultValue>`,
    '  </InputItem>',
    '</CiscoIPPhoneInput>',
  ].join('\n');
}
