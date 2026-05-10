export const mapCodeToYear = (code: any): string | null => {
  if (!code) return null;
  const c = code.toString().toLowerCase();
  
  // Secondary Level
  if (c.startsWith('61')) return '1as';
  if (c.startsWith('62')) return '2as';
  if (c.startsWith('63')) return '3as';
  
  // Middle Level
  if (c.startsWith('41')) return '1am';
  if (c.startsWith('42')) return '2am';
  if (c.startsWith('43')) return '3am';
  if (c.startsWith('44')) return '4am';

  // Specific keyword checks
  if (c.includes('1as')) return '1as';
  if (c.includes('2as')) return '2as';
  if (c.includes('3as')) return '3as';
  if (c.includes('1am')) return '1am';
  if (c.includes('2am')) return '2am';
  if (c.includes('3am')) return '3am';
  if (c.includes('4am')) return '4am';
  if (c.includes('1ap')) return '1ap';
  if (c.includes('2ap')) return '2ap';
  if (c.includes('3ap')) return '3ap';
  if (c.includes('4ap')) return '4ap';
  if (c.includes('5ap')) return '5ap';
  
  // Potential single digit mappings (Primary)
  if (c === '1') return '1ap';
  if (c === '2') return '2ap';
  if (c === '3') return '3ap';
  if (c === '4') return '4ap';
  if (c === '5') return '5ap';

  return null;
};
