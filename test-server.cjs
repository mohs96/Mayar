async function run() {
  const res = await fetch('http://localhost:3000/api/health', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ test: 123 })
  });
  console.log(await res.text());
}
run();
