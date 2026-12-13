import { emitKeypressEvents } from 'node:readline'

export async function promptPassword() {
  if (!process.stdin.isTTY) throw new Error('Jalankan npm run admin:create langsung di terminal untuk memasukkan password.')
  emitKeypressEvents(process.stdin)
  const read = label => new Promise((resolve, reject) => {
    let value = ''
    process.stdout.write(label)
    process.stdin.setRawMode(true)
    process.stdin.resume()
    const finish = () => {
      process.stdin.removeListener('keypress', onKey)
      process.stdin.setRawMode(false)
      process.stdin.pause()
      process.stdout.write('\n')
    }
    const onKey = (character, key = {}) => {
      if (key.ctrl && key.name === 'c') { finish(); reject(new Error('Pembuatan admin dibatalkan.')); return }
      if (key.name === 'return' || key.name === 'enter') { finish(); resolve(value); return }
      if (key.name === 'backspace') { value = value.slice(0, -1); return }
      if (character && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(character) && value.length < 256) value += character
    }
    process.stdin.on('keypress', onKey)
  })
  const password = await read('Password admin (minimal 8 karakter, input disembunyikan): ')
  if (password.length < 8) throw new Error('Password harus minimal 8 karakter.')
  const confirmation = await read('Ulangi password: ')
  if (password !== confirmation) throw new Error('Konfirmasi password tidak sama.')
  return password
}
