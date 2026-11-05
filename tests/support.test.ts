import { describe, it, expect } from 'vitest';
import { supportPhone, intlDigits, localDisplay, telHref, whatsappHref, helpMessage, DEFAULT_SUPPORT_PHONE, supportPhone2 } from '@/lib/support';

describe('support contact', () => {
  it('defaults to the EcoImpact support line', () => {
    expect(supportPhone({})).toBe('0759657590');
    expect(DEFAULT_SUPPORT_PHONE).toBe('0759657590');
  });
  it('has a second call line that can be changed', () => {
    expect(supportPhone2({})).toBe('0724406054');
    expect(supportPhone2({ SUPPORT_PHONE_2: '0712 345 678' })).toBe('0712 345 678');
    expect(supportPhone2({ SUPPORT_PHONE_2: 'nope' })).toBe('0724406054');
  });
  it('writes the number the ways people and phones need it', () => {
    expect(intlDigits('0759657590')).toBe('254759657590');
    expect(intlDigits('+254 759 657 590')).toBe('254759657590');
    expect(localDisplay('0759657590')).toBe('0759 657 590');
    expect(localDisplay('+254759657590')).toBe('0759 657 590');
    expect(telHref('0759657590')).toBe('tel:+254759657590');
    expect(whatsappHref('0759657590', 'Hi there')).toBe('https://wa.me/254759657590?text=Hi%20there');
  });
  it('accepts a different valid Kenyan number and ignores nonsense', () => {
    expect(supportPhone({ SUPPORT_PHONE: '0712 345 678' })).toBe('0712 345 678');
    expect(supportPhone({ SUPPORT_PHONE: '+254112345678' })).toBe('+254112345678');
    expect(supportPhone({ SUPPORT_PHONE: 'call us' })).toBe('0759657590');
    expect(supportPhone({ SUPPORT_PHONE: '12345' })).toBe('0759657590');
  });
  it('starts a message with who and where', () => {
    const m = helpMessage({ name: 'Amina', role: 'Collector / driver', org: 'Verde' }, '/collect');
    expect(m).toContain('Name: Amina (Collector / driver, Verde)');
    expect(m).toContain('Page: /collect');
    expect(helpMessage(null, null)).toBe('Hello EcoImpact support, I need help.\nThe problem: ');
  });
});
