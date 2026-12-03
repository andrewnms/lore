export type MailHost = 'google' | 'microsoft'

export interface DnsLine {
  what: string
  type: 'TXT' | 'CNAME'
  host: string
  value: string
  note: string
  copy: boolean
}

export function readDomain(input: string): string | null {
  const domain = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '')
  return /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? domain : null
}

export function dnsLines(domain: string, host: MailHost): DnsLine[] {
  const spf = host === 'google' ? 'include:_spf.google.com' : 'include:spf.protection.outlook.com'
  const dkim: DnsLine[] =
    host === 'google'
      ? [
          {
            what: 'DKIM',
            type: 'TXT',
            host: `google._domainkey.${domain}`,
            value: 'Google makes this one for you. In the Google Admin console open Apps, Google Workspace, Gmail, Authenticate email, press Generate new record, and paste what it gives you here.',
            note: 'After it is added, go back and press Start authentication.',
            copy: false,
          },
        ]
      : [1, 2].map((n) => ({
          what: `DKIM ${n} of 2`,
          type: 'CNAME' as const,
          host: `selector${n}._domainkey.${domain}`,
          value: `selector${n}-${domain.replace(/\./g, '-')}._domainkey.<your-tenant>.onmicrosoft.com`,
          note: 'Microsoft shows the exact value in the Defender portal under Email authentication, DKIM. Then turn DKIM on there.',
          copy: true,
        }))
  return [
    { what: 'SPF', type: 'TXT', host: domain, value: `v=spf1 ${spf} ~all`, note: 'Only one SPF line per domain. If one is there already, add the include part to it.', copy: true },
    ...dkim,
    {
      what: 'DMARC',
      type: 'TXT',
      host: `_dmarc.${domain}`,
      value: `v=DMARC1; p=none; rua=mailto:dmarc@${domain}; fo=1`,
      note: 'Start with p=none. After two clean weeks change it to p=quarantine.',
      copy: true,
    },
  ]
}

export function warmUpSteps(): string[] {
  return [
    'Send cold email from a second domain, never from the one your website is on. If a cold email gets marked as spam, your main email stays safe.',
    'Add the lines above, wait an hour, then check them with a free DNS checker.',
    'Turn on warm-up in your email tool and let it run for 14 days before the first real email.',
    'Start at 10 emails a day from each inbox. Add 5 a day. Stop at 30.',
    'Use at most 3 inboxes on one domain.',
    'Plain text, no pictures, at most one link in each email.',
  ]
}
