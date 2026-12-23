export const offlineLauncher = String.raw`from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import os,re,webbrowser,io,secrets
os.chdir(Path(__file__).resolve().parent)
class Local(SimpleHTTPRequestHandler):
 def end_headers(self):
  nonce = getattr(self,"nonce","")
  self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self'; script-src 'self' 'nonce-"+nonce+"'; worker-src blob:; style-src 'self' 'unsafe-inline' data:; font-src data:; img-src 'self' blob: data:; media-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'")
  self.send_header('X-Content-Type-Options','nosniff')
  super().end_headers()
 def send_head(self):
  # Handle a single media range without loading the entire file into memory.
  self.nonce = secrets.token_urlsafe(24)
  self.remaining = None
  path = Path(self.translate_path(self.path))
  root = Path.cwd()
  if path == root:
   path = root / 'index.html'
  if (path.is_symlink() or path.parent.is_symlink() or
      (path.parent == root and path.name not in ('index.html','player.css','player.js','play.json','sha256.json')) or
      path.parent not in (root, root / 'assets', root / 'components') or not path.is_file()):
   self.send_error(404)
   return None
  try:
   stream = path.open('rb')
  except OSError:
   self.send_error(404)
   return None
  try:
   size = os.fstat(stream.fileno()).st_size
   if path.name == 'index.html' and path.parent == root:
    with stream:
     page = stream.read().replace(b'<script src="./player.js"', b'<script nonce="' + self.nonce.encode() + b'" src="./player.js"', 1)
    stream, size = io.BytesIO(page), len(page)
   first, last = 0, size - 1
   partial = self.headers.get('Range') if self.command == 'GET' else None
   if partial is not None:
    match = re.fullmatch(r'bytes=([0-9]{0,18})-([0-9]{0,18})',partial.strip(),re.I)
    if match:
     begin, end = match.groups()
     if begin:
      first = int(begin)
      if end:
       last = min(last,int(end))
     elif end:
      first = max(0,size-int(end))
     else:
      match = None
    if not match or first > last:
     stream.close()
     self.send_response(416)
     self.send_header('Content-Range','bytes */%d' % size)
     self.send_header('Content-Length','0')
     self.end_headers()
     return None
   self.remaining = last - first + 1
   stream.seek(first)
   self.send_response(206 if partial is not None else 200)
   self.send_header('Content-Type',self.guess_type(str(path)))
   self.send_header('Accept-Ranges','bytes')
   if partial is not None:
    self.send_header('Content-Range','bytes %d-%d/%d' % (first,last,size))
   self.send_header('Content-Length',str(self.remaining))
   self.end_headers()
   return stream
  except BaseException:
   stream.close()
   raise
 def copyfile(self,source,outputfile):
  try:
   while self.remaining:
    chunk = source.read(min(self.remaining,65536))
    if not chunk:
     break
    outputfile.write(chunk)
    self.remaining -= len(chunk)
  except (ConnectionResetError,BrokenPipeError):
   pass
 def guess_type(self,path):
  if Path(path).parent.name == 'components':
   return 'application/json'
  media = {'.wav':'audio/wav','.mp3':'audio/mpeg','.m4a':'audio/mp4','.mp4':'video/mp4','.webm':'video/webm','.svg':'image/svg+xml'}
  if Path(path).suffix in media:
   return media[Path(path).suffix]
  return super().guess_type(path)
if __name__ == '__main__':
 with ThreadingHTTPServer(('127.0.0.1',int(os.getenv('II_OFFLINE_PORT','8765'))),Local) as http:
  url = 'http://127.0.0.1:%d/' % http.server_port
  print(url,flush=True)
  if not os.getenv('II_NO_OPEN'):webbrowser.open(url)
  http.serve_forever()
`;
