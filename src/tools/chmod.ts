interface Permissions {
  read: boolean
  write: boolean
  execute: boolean
}

function permissions(bits: number): Permissions {
  return { read: Boolean(bits & 4), write: Boolean(bits & 2), execute: Boolean(bits & 1) }
}

function symbolicGroup(flags: Permissions, special: boolean, marker: 's' | 't'): string {
  const execute = special ? flags.execute ? marker : marker.toUpperCase() : flags.execute ? 'x' : '-'
  return `${flags.read ? 'r' : '-'}${flags.write ? 'w' : '-'}${execute}`
}

export function calculateChmod(input: string): string {
  if (input.length > 64) {
    throw new Error('chmod accepts at most 64 input UTF-16 code units, including surrounding whitespace.')
  }
  const value = input.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
  let mode = 0
  if (/^[0-7]{3,4}$/.test(value)) {
    mode = Number.parseInt(value, 8)
  } else if (/^[r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-]$/.test(value)) {
    for (let index = 0; index < 9; index += 1) {
      if (/[rwxst]/.test(value.charAt(index))) mode |= 2 ** (8 - index)
    }
    if (/[sS]/.test(value.charAt(2))) mode |= 0o4000
    if (/[sS]/.test(value.charAt(5))) mode |= 0o2000
    if (/[tT]/.test(value.charAt(8))) mode |= 0o1000
  } else {
    throw new Error('Enter exactly three or four octal digits (0-7), or nine permission characters such as rwxr-xr-x. Use s/S only in user/group execute positions and t/T only in other execute position; omit file-type prefixes and chmod commands.')
  }

  const user = permissions(mode >> 6)
  const group = permissions(mode >> 3)
  const other = permissions(mode)
  const special = { setuid: Boolean(mode & 0o4000), setgid: Boolean(mode & 0o2000), sticky: Boolean(mode & 0o1000) }
  const output = JSON.stringify({
    octal: mode.toString(8).padStart(4, '0'),
    symbolic: symbolicGroup(user, special.setuid, 's') + symbolicGroup(group, special.setgid, 's') + symbolicGroup(other, special.sticky, 't'),
    user,
    group,
    other,
    special,
  }, null, 2)
  if (output.length > 4_096) {
    throw new Error('The complete chmod result exceeds 4,096 output UTF-16 code units. Nothing was truncated.')
  }
  return output
}
