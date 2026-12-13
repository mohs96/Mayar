#!/bin/bash
sed -i 's/const docRef = doc(collection(db, '\''studentCodes'\''));/const docRef = doc(db, '\''studentCodes'\'', codeString);/g' src/services/studentService.ts
sed -i 's/const q = query(collection(db, '\''studentCodes'\''), where('\''code'\'', '\''=='\'', codeStr));/const codeDocRef = doc(db, '\''studentCodes'\'', codeStr);\n    const codeDoc = await getDoc(codeDocRef);/g' src/services/studentService.ts
sed -i 's/const snapshot = await getDocs(q);/if (!codeDoc.exists()) throw new Error('\''الكود غير موجود'\'');/g' src/services/studentService.ts
sed -i 's/if (snapshot.empty) throw new Error('\''الكود غير موجود'\'');//g' src/services/studentService.ts
sed -i 's/const codeDoc = snapshot.docs\[0\];//g' src/services/studentService.ts
