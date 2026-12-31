import http.server as h,json
class Mock(h.BaseHTTPRequestHandler):
 count=0
 def do_POST(self):
  data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  assert all('local' not in m and m['content']!='secret' for m in data['messages'])
  Mock.count+=1
  self.send_response(503 if Mock.count==1 else 200)
  self.end_headers()
  if Mock.count==2:self.wfile.write(b'data: {"choices":[{"delta":{"content":"cloud-ok"}}]}\n\ndata: [DONE]\n\n')
s=h.HTTPServer(('127.0.0.1',51839),Mock)
s.timeout=100
for _ in range(2):s.handle_request()
