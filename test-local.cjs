async function run() {
  const res = await fetch('http://localhost:3000/api/grading/exams/test/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answers: [] })
  });
  console.log(await res.text());
}
run();
