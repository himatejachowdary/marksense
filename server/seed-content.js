// Fictional demo content. In every question the FIRST option is the right one; seed.js shuffles them.
// Order per topic: 0-1 first quiz, 2-3 second quiz, 4 the open test, 5-6 practice pool.
export const COURSES = [
  {
    code: 'CS301',
    title: 'Database Systems',
    teacher: 0,
    doubt: {
      topic: 3,
      by: 2,
      solved: true,
      title: 'Why does an index make inserts slower?',
      body: 'The notes say an index speeds up reading. Why not simply put one on every column?',
      replies: [
        [1, 'Because the index is a second copy that has to stay sorted.'],
        [
          'teacher',
          'Exactly. Every insert must also update each index on the table. Five indexes mean five extra writes, so index the columns you search by, not all of them.',
        ],
      ],
    },
    description: 'Relational design, SQL, transactions and indexing, with PostgreSQL used throughout.',
    topics: [
      {
        name: 'Normalisation',
        note: `Normalisation is the process of arranging tables so that each fact is stored in exactly one place.
A functional dependency is a rule saying that the value of one set of columns decides the value of another column.
A partial dependency is a dependency of a non-key column on only part of a composite key.
A transitive dependency is a dependency of a non-key column on another non-key column.
A candidate key is a minimal set of columns that identifies every row uniquely.
Second normal form is a design in first normal form that has no partial dependencies.
Third normal form is a design in second normal form where no non-key column depends on another non-key column.

Worked example. Take the table orders(order_id, product_id, product_name, quantity) with the key (order_id, product_id). The column product_name depends on product_id alone, which is only part of the key. Moving product_name to a products table removes the problem, and renaming a product then means changing one row.

Denormalising is sometimes right. A report that joins nine tables on every page load may be better served by a summary table, as long as somebody owns the job of keeping it correct.`,
        q: [
          [
            'A table has key (order_id, product_id) and a column product_name that depends only on product_id. Which normal form does it break first?',
            ['Second normal form', 'First normal form', 'Third normal form', 'Boyce-Codd normal form'],
            'product_name depends on part of a composite key. That is a partial dependency, which second normal form forbids.',
            'medium',
          ],
          [
            'What does first normal form require of every column value?',
            [
              'It holds a single, indivisible value',
              'It is never null',
              'It depends on the whole key',
              'It is unique in the table',
            ],
            'First normal form rules out lists and repeating groups inside a single column.',
            'easy',
          ],
          [
            'In staff(emp_id, dept_id, dept_phone), dept_phone depends on dept_id. What is this called?',
            ['A transitive dependency', 'A partial dependency', 'A multivalued dependency', 'A trivial dependency'],
            'The non-key column dept_phone depends on another non-key column, dept_id.',
            'easy',
          ],
          [
            'A phone number is stored in 400 rows and only 399 get updated. Which problem is this?',
            ['Update anomaly', 'Insertion anomaly', 'Deletion anomaly', 'Phantom read'],
            'The same fact stored many times can become inconsistent when only some copies change.',
            'easy',
          ],
          [
            'Relation R(A,B,C) has the dependencies A→B and B→C, and A is the key. Which split reaches third normal form and loses nothing?',
            ['(A,B) and (B,C)', '(A,B) and (A,C)', '(A,C) and (B,C)', '(A), (B) and (C)'],
            'Splitting on B removes the transitive dependency. B is the key of the second table, so the join gives back the original rows, and both dependencies are kept.',
            'hard',
          ],
          [
            'Which set of columns is a candidate key?',
            [
              'A minimal set that identifies each row uniquely',
              'Any set that contains the primary key',
              'The set of all foreign keys',
              'Any column with an index',
            ],
            'Minimal means that removing any column would lose uniqueness.',
            'easy',
          ],
          [
            'Why might a team denormalise a reporting table on purpose?',
            [
              'To avoid expensive joins on reads',
              'To make updates simpler',
              'To remove the need for keys',
              'To save disk space',
            ],
            'Repeating data costs space and careful updates, but reads get faster because fewer joins are needed.',
            'medium',
          ],
        ],
      },
      {
        name: 'SQL Queries and Joins',
        note: `An inner join is a join that keeps only the row pairs that match in both tables.
A left join is a join that keeps every row of the left table and fills in nulls where the right table has no match.
A subquery is a query written inside another query, often in a WHERE or FROM clause.
An aggregate function is a function that turns many rows into one value, such as COUNT or AVG.
A common table expression is a named query placed before the main query with the keyword WITH.

WHERE filters rows before grouping. HAVING filters groups after grouping. A condition on COUNT(*) therefore belongs in HAVING.

Null is not a value but the absence of one. The comparison x = NULL is never true, so write x IS NULL. COUNT(column) skips nulls while COUNT(*) counts every row.

A frequent mistake: putting a condition on the right table of a left join into WHERE. The unmatched rows have nulls there, fail the condition and disappear, and the left join quietly becomes an inner join. Put the condition in ON.`,
        q: [
          [
            'You need every student, including those with no submissions. Which join from students to submissions fits?',
            ['LEFT JOIN', 'INNER JOIN', 'CROSS JOIN', 'SELF JOIN'],
            'A left join keeps all rows from students and fills in nulls when no submission matches.',
            'easy',
          ],
          [
            'Which clause can filter on COUNT(*) > 5 after grouping?',
            ['HAVING', 'WHERE', 'ORDER BY', 'DISTINCT'],
            'WHERE runs before the groups exist. HAVING runs after.',
            'easy',
          ],
          [
            'A column has the values 10, NULL, 20. What do COUNT(*) and COUNT(column) return?',
            ['3 and 2', '3 and 3', '2 and 2', '2 and 3'],
            'COUNT(*) counts rows, while COUNT(column) skips nulls.',
            'medium',
          ],
          [
            'Which condition finds rows where the email is missing?',
            ['email IS NULL', 'email = NULL', "email = ''", 'NOT email'],
            'Comparing anything with NULL using = gives unknown, never true.',
            'easy',
          ],
          [
            "A LEFT JOIN has WHERE right_table.status = 'paid'. What happens to left rows with no match?",
            [
              'They disappear from the result',
              'They stay with a null status',
              'They are returned twice',
              'The query fails with an error',
            ],
            'Their status is null, the condition is not true, and WHERE removes them. The condition belongs in ON.',
            'hard',
          ],
          [
            'Which function gives the average of a column while ignoring nulls?',
            ['AVG', 'SUM', 'COUNT', 'MEDIAN'],
            'AVG divides the sum by the number of non-null values.',
            'easy',
          ],
          [
            'Table A has 4 rows and table B has 5. How many rows does A CROSS JOIN B return?',
            ['20', '9', '5', '4'],
            'A cross join pairs each row with every row of the other table: 4 × 5.',
            'medium',
          ],
        ],
      },
      {
        name: 'Transactions',
        note: `A transaction is a group of statements that succeeds as a whole or has no effect at all.
Atomicity is the guarantee that either all statements of a transaction take effect or none do.
Isolation is the guarantee that transactions running together do not see each other's unfinished work.
Durability is the guarantee that committed changes survive a crash or power failure.
A dirty read is a read of data written by a transaction that has not committed yet.
A deadlock is a state where two transactions each wait for a lock that the other one holds.

Databases break a deadlock by choosing one transaction and rolling it back. The application should be ready to retry it. Taking locks in the same order everywhere prevents most deadlocks.

A lost update happens when two sessions read the same balance, both add to it, and the second write overwrites the first. SELECT ... FOR UPDATE locks the row so that the second session waits for the first.`,
        q: [
          [
            'Money leaves account A, and the server crashes before account B is credited. Which property makes the database undo the debit?',
            ['Atomicity', 'Durability', 'Isolation', 'Consistency'],
            'A transaction takes effect as a whole or not at all, so the unfinished transfer is rolled back.',
            'medium',
          ],
          [
            'Which statement makes the changes of a transaction permanent?',
            ['COMMIT', 'ROLLBACK', 'SAVEPOINT', 'BEGIN'],
            'COMMIT ends the transaction and keeps its changes.',
            'easy',
          ],
          [
            'Transaction 1 reads a row that transaction 2 has changed but not committed. What is this?',
            ['A dirty read', 'A phantom read', 'A lost update', 'A deadlock'],
            'The data was never committed and may still be rolled back.',
            'easy',
          ],
          [
            'T1 holds a lock on row A and wants row B. T2 holds row B and wants row A. What does the database usually do?',
            ['Rolls one of them back', 'Waits forever', 'Lets both write', 'Restarts the server'],
            'It detects the deadlock and picks one transaction to cancel so the other can finish.',
            'medium',
          ],
          [
            'Two clerks read a stock level of 10 at the same moment, and each writes back 9. How do you prevent the wrong total?',
            [
              'Lock the row with SELECT ... FOR UPDATE',
              'Add an index on the stock column',
              'Use READ UNCOMMITTED',
              'Commit after each read',
            ],
            'This is a lost update. Locking the row makes the second clerk wait and read the fresh value.',
            'hard',
          ],
          [
            'Which property says committed data survives a power failure?',
            ['Durability', 'Isolation', 'Atomicity', 'Availability'],
            'Databases write a log to disk before confirming the commit.',
            'easy',
          ],
          [
            'A row that was not there before appears when the same range query is run twice in one transaction. What is it?',
            ['A phantom read', 'A dirty read', 'A cascading rollback', 'A write skew'],
            'Another transaction inserted a matching row and committed in between.',
            'medium',
          ],
        ],
      },
      {
        name: 'Indexing',
        note: `An index is a separate structure that lets the database find rows without reading the whole table.
A sequential scan is a read of every row in a table from start to finish.
A composite index is an index built on two or more columns in a fixed order.
A covering index is an index that holds every column a query needs, so the table itself is not read.
Selectivity is the share of rows that a condition keeps, where a small share makes an index useful.

A composite index on (course_id, created_at) helps queries that filter on course_id, or on both columns. It does little for a query that filters on created_at only, for the same reason a phone book sorted by surname does not help you find people by first name.

Indexes are not free. Each INSERT, and each UPDATE of an indexed column, has to maintain them. Use EXPLAIN ANALYZE to see whether an index is really used.`,
        q: [
          [
            'An index exists on (course_id, created_at). Which query gains the least from it?',
            [
              'WHERE created_at > a date',
              'WHERE course_id = 7',
              'WHERE course_id = 7 AND created_at > a date',
              'WHERE course_id = 7 ORDER BY created_at',
            ],
            'The index is sorted by course_id first. Without that column the matching rows are scattered through it.',
            'hard',
          ],
          [
            'What is the main cost of adding more indexes to a table?',
            ['Writes become slower', 'Reads become slower', 'Joins stop working', 'Rows lose their order'],
            'Every write has to update the indexes as well as the table.',
            'easy',
          ],
          [
            'Which structure do most relational databases use for a default index?',
            ['B-tree', 'Linked list', 'Stack', 'Binary heap'],
            'B-trees keep keys sorted and need few disk reads, so they serve both equality and range lookups.',
            'easy',
          ],
          [
            'Which column gains least from an ordinary index?',
            ['A true/false flag split evenly', 'An email address', 'An order number', 'A national ID'],
            'Half the table matches either value, so reading the whole table is usually cheaper.',
            'medium',
          ],
          [
            "A query runs WHERE lower(email) = 'a@b.in' and ignores the index on email. What is the best fix?",
            [
              'Create an index on lower(email)',
              'Create a second index on email',
              'Remove the index on email',
              'Add ORDER BY email',
            ],
            'The index holds the original values, not the lowercased ones. An expression index stores what the query searches for.',
            'hard',
          ],
          [
            'Which PostgreSQL command shows the plan and the real run time of a query?',
            ['EXPLAIN ANALYZE', 'SHOW PLAN', 'DESCRIBE', 'VACUUM'],
            'EXPLAIN shows the plan, and ANALYZE runs the query and adds timings.',
            'easy',
          ],
          [
            'Every column a query needs is inside the index. What can the database skip?',
            ['Reading the table rows', 'Checking permissions', 'Parsing the query', 'Reading the index'],
            'This is an index-only scan, which a covering index makes possible.',
            'medium',
          ],
        ],
      },
    ],
  },
  {
    code: 'CS302',
    title: 'Operating Systems',
    teacher: 1,
    description: 'How an operating system shares the processor, memory and disk between programs.',
    topics: [
      {
        name: 'Processes and Threads',
        note: `A process is a running program together with its own memory and open files.
A thread is a path of execution inside a process that shares the memory of that process.
A context switch is the work of saving the state of one thread and loading the state of another.
A zombie process is a process that has finished but whose exit status has not been collected by its parent.
The process control block is a kernel record that holds the state, registers and open files of a process.

Threads of one process share the heap and global variables, but each has its own stack and registers. Sharing makes communication cheap and mistakes easy.

On Unix, fork creates a child that is a copy of its parent. It returns 0 in the child and the child's process ID in the parent.`,
        q: [
          [
            'What do two threads of the same process NOT share?',
            ['The stack', 'The heap', 'Global variables', 'Open files'],
            'Each thread needs its own stack for its function calls. The rest belongs to the process.',
            'easy',
          ],
          [
            'What does fork() return in the child process?',
            ['0', "The parent's process ID", '1', '-1'],
            'The child gets 0, and the parent gets the process ID of the child.',
            'medium',
          ],
          [
            'A process has exited, but its entry stays because the parent never called wait(). What is it?',
            ['A zombie process', 'An orphan process', 'A daemon', 'A blocked process'],
            'The entry stays so the parent can still read the exit status.',
            'medium',
          ],
          [
            'A running process asks for data from disk. Which state does it enter?',
            ['Waiting', 'Ready', 'New', 'Terminated'],
            'It cannot continue until the data arrives, so it gives up the processor and waits.',
            'easy',
          ],
          [
            'How many processes exist in total after a program calls fork() three times in a row?',
            ['8', '3', '4', '6'],
            'Each call doubles the number of processes: 1, 2, 4, 8.',
            'hard',
          ],
          [
            'Why is switching between threads of one process cheaper than switching between processes?',
            [
              'The memory mapping stays the same',
              'Threads have no registers',
              'Threads never block',
              'The kernel is not involved',
            ],
            'The address space does not change, so the address translation cache stays useful.',
            'medium',
          ],
          [
            'Where does the kernel keep the saved registers of a process that is not running?',
            ['In the process control block', 'In the page table', 'In the swap file', 'In the boot sector'],
            'The process control block holds all the kernel needs to resume the process.',
            'easy',
          ],
        ],
      },
      {
        name: 'CPU Scheduling',
        note: `Turnaround time is the time from the arrival of a job until it finishes.
Waiting time is the total time a job spends in the ready queue.
Starvation is a situation where a job never runs because others are always chosen first.
Round robin is a scheduling method that gives each job a fixed slice of time in turn.
The convoy effect is a slowdown in which many short jobs wait behind one long job.

Shortest job first gives the lowest average waiting time when all jobs are known in advance, but real systems must guess how long a job will take.

Ageing solves starvation: the longer a job waits, the higher its priority becomes, so that it is chosen in the end.`,
        q: [
          [
            'Three jobs of 24, 3 and 3 ms arrive together and run in that order. What is the average waiting time?',
            ['17 ms', '10 ms', '3 ms', '27 ms'],
            'They wait 0, 24 and 27 ms. The sum is 51, and 51 / 3 = 17.',
            'hard',
          ],
          [
            'Which method gives each job a fixed slice of time in turn?',
            ['Round robin', 'First come first served', 'Shortest job first', 'Priority scheduling'],
            'After its slice the job goes to the back of the queue.',
            'easy',
          ],
          [
            'Which technique prevents starvation under priority scheduling?',
            ['Ageing', 'Paging', 'Spooling', 'Thrashing'],
            'Raising the priority of jobs that have waited long means each one runs in the end.',
            'easy',
          ],
          [
            'What happens to round robin when the time slice becomes very large?',
            [
              'It behaves like first come first served',
              'It behaves like shortest job first',
              'Context switches increase',
              'Jobs starve',
            ],
            'Every job finishes within its first slice, so jobs simply run in order of arrival.',
            'medium',
          ],
          [
            'Jobs of 6, 8, 7 and 3 ms arrive together. What is the average waiting time under shortest job first?',
            ['7 ms', '6 ms', '10.25 ms', '13 ms'],
            'The order is 3, 6, 7, 8. They wait 0, 3, 9 and 16 ms, and 28 / 4 = 7.',
            'hard',
          ],
          [
            'Turnaround time minus burst time gives what, for a job without input or output?',
            ['Waiting time', 'Response time', 'Throughput', 'Arrival time'],
            'A job is either running or waiting between its arrival and its end.',
            'medium',
          ],
          [
            'Many short jobs wait behind one long job. What is this called?',
            ['The convoy effect', 'Thrashing', 'Priority inversion', 'Deadlock'],
            'It is typical of first come first served.',
            'easy',
          ],
        ],
      },
      {
        name: 'Memory Management',
        note: `A page is a fixed-size block of virtual memory.
A frame is a fixed-size block of physical memory that can hold one page.
A page fault is an event raised when a program touches a page that is not in physical memory.
Thrashing is a state where the system spends more time moving pages than running programs.
Internal fragmentation is wasted space inside a block that was given to a process.
The translation lookaside buffer is a small, fast cache of recent page table entries.

With pages of 4 KB the lowest 12 bits of an address are the offset, because 2 to the power 12 is 4096. The remaining bits select the page.

Page replacement decides which page leaves when memory is full. Least recently used removes the page that has gone unused for the longest time.`,
        q: [
          [
            'Pages are 4 KB. How many bits of an address form the offset?',
            ['12', '10', '8', '16'],
            '4 KB is 4096 bytes, and 2^12 = 4096.',
            'medium',
          ],
          [
            'A program touches a page that is not in physical memory. What happens?',
            ['A page fault', 'A segmentation fault', 'A context switch', 'A system reboot'],
            'The kernel loads the page and then restarts the instruction.',
            'easy',
          ],
          [
            'The system spends more time moving pages than running programs. What is this?',
            ['Thrashing', 'Swapping', 'Compaction', 'Ageing'],
            'The working sets of the running programs do not fit in memory together.',
            'easy',
          ],
          [
            'A process asks for 13 KB and receives four pages of 4 KB. What is the wasted 3 KB called?',
            ['Internal fragmentation', 'External fragmentation', 'A memory leak', 'Page table overhead'],
            'The waste lies inside memory that was given to the process.',
            'medium',
          ],
          [
            `
              With 3 empty frames and least recently used replacement,
                how many page faults does the sequence 1 2 3 1 4 2 cause?
            `,
            ['5', '4', '6', '3'],
            '1, 2 and 3 fault, 1 is a hit, 4 replaces 2, then 2 faults again. That makes five.',
            'hard',
          ],
          [
            'What does the translation lookaside buffer store?',
            ['Recent page-to-frame translations', 'Recently read files', 'Program instructions', 'Free memory blocks'],
            'A hit avoids reading the page table from memory.',
            'medium',
          ],
          [
            'Which kind of fragmentation does paging remove?',
            ['External', 'Internal', 'Both kinds', 'Neither kind'],
            'Any free frame fits any page, so gaps between blocks no longer matter.',
            'medium',
          ],
        ],
      },
      {
        name: 'Synchronisation',
        note: `A race condition is a bug where the result depends on the order in which threads happen to run.
A critical section is a piece of code that only one thread may execute at a time.
A mutex is a lock that only the thread holding it may release.
A semaphore is a counter with two atomic operations that make threads wait or wake up.
A spinlock is a lock whose waiting threads keep checking instead of going to sleep.

Four conditions must hold together for a deadlock: mutual exclusion, hold and wait, no preemption and circular wait. Breaking any one of them prevents it. Taking locks in one fixed order breaks circular wait.

The statement count = count + 1 is not one step. It reads, adds and writes. Two threads that interleave these steps can lose an update.`,
        q: [
          [
            'Two threads each run count = count + 1 once, without a lock, starting at 0. Which final values are possible?',
            ['1 or 2', 'Only 2', 'Only 1', '0, 1 or 2'],
            'If both read 0 before either one writes, one update is lost and the result is 1.',
            'hard',
          ],
          [
            'What is a piece of code called that only one thread may execute at a time?',
            ['A critical section', 'A kernel module', 'A thread pool', 'An interrupt handler'],
            'Locks are used to protect critical sections.',
            'easy',
          ],
          [
            'All threads take their locks in the same fixed order. Which deadlock condition does this break?',
            ['Circular wait', 'Mutual exclusion', 'Hold and wait', 'No preemption'],
            'A cycle would need one thread to take the locks in the opposite order.',
            'medium',
          ],
          [
            'A counting semaphore starts at 3. How many threads can pass wait() before one blocks?',
            ['3', '2', '1', '4'],
            'Each wait() lowers the counter, and the fourth caller finds it at zero.',
            'easy',
          ],
          [
            'When is a spinlock a better choice than a sleeping lock?',
            [
              'When the lock is held very briefly on several cores',
              'When there is a single core',
              'When the lock is held during disk access',
              'When many threads wait for a long time',
            ],
            'Going to sleep and waking up can cost more than a very short wait.',
            'hard',
          ],
          [
            'What separates a mutex from a binary semaphore?',
            [
              'Only the holder may release a mutex',
              'A mutex can count to ten',
              'A semaphore cannot block',
              'A mutex works without the kernel',
            ],
            'A mutex has an owner. Any thread may signal a semaphore.',
            'medium',
          ],
          [
            'Which of these is NOT one of the four deadlock conditions?',
            ['Starvation', 'Mutual exclusion', 'Hold and wait', 'Circular wait'],
            'The fourth condition is no preemption.',
            'easy',
          ],
        ],
      },
    ],
  },
  {
    code: 'CS210',
    title: 'Python Programming',
    teacher: 0,
    doubt: {
      topic: 1,
      by: 0,
      solved: false,
      title: 'My default list keeps old values between calls',
      body: 'def add(x, items=[]): returns a longer list every time I call it. I expected a new list each time.',
      replies: [
        [6, 'The default is made once, when the function is defined. Try items=None and create the list inside.'],
      ],
    },
    description: 'Python from data types to files and errors, for second-year students.',
    topics: [
      {
        name: 'Data Types',
        note: `A list is an ordered collection whose items can be changed after creation.
A tuple is an ordered collection whose items cannot be changed after creation.
A dictionary is a collection of keys, each pointing to a value.
A set is a collection that keeps each item only once and has no positions.
A string is an immutable sequence of characters.

Names in Python refer to objects. After b = a, both names refer to the same list, and a change made through b is visible through a. Use a.copy() or a[:] to get a separate list.

Dictionary keys must be hashable. Strings, numbers and tuples of these work. Lists do not.`,
        q: [
          [
            'After a = [1, 2]; b = a; b.append(3), what is a?',
            ['[1, 2, 3]', '[1, 2]', '[3]', 'An error is raised'],
            'Both names refer to the same list object.',
            'medium',
          ],
          [
            'Which of these can NOT be a dictionary key?',
            ['[1, 2]', '(1, 2)', "'12'", '12'],
            'Lists can change, so they are not hashable.',
            'medium',
          ],
          ['What is len({1, 2, 2, 3})?', ['3', '4', '2', '6'], 'A set keeps each item only once.', 'easy'],
          ['What does 7 // 2 give?', ['3', '3.5', '4', '1'], '// divides and rounds down.', 'easy'],
          [
            'What does [[0] * 2] * 2 hold after its first item is changed with x[0][0] = 5?',
            ['[[5, 0], [5, 0]]', '[[5, 0], [0, 0]]', '[[5, 5], [0, 0]]', '[[5, 5], [5, 5]]'],
            'The outer list holds the same inner list twice, so both rows show the change.',
            'hard',
          ],
          [
            "What is 'python'[1:4]?",
            ["'yth'", "'pyt'", "'ytho'", "'pyth'"],
            'A slice starts at index 1 and stops before index 4.',
            'easy',
          ],
          [
            "What does {'a': 1}.get('b', 0) return?",
            ['0', 'None', '1', 'It raises KeyError'],
            'The second argument of get is returned when the key is missing.',
            'easy',
          ],
        ],
      },
      {
        name: 'Functions',
        note: `A parameter is a name in a function definition that receives a value when the function is called.
A default argument is a value used when the caller leaves that parameter out.
A closure is a function that remembers variables from the place where it was defined.
A lambda is a small function without a name, written as a single expression.
A decorator is a function that takes a function and returns a new version of it.

Default values are created once, when the def line runs. A list used as a default is therefore shared by all calls. Use None as the default and create the list inside the function.

A function without a return statement returns None. This is why print(my_list.sort()) shows None: sort changes the list and returns nothing.`,
        q: [
          [
            'def add(x, items=[]): items.append(x); return items. What does the second of two calls add(1), add(2) return?',
            ['[1, 2]', '[2]', '[1]', 'An error is raised'],
            'The default list is created once and shared by both calls.',
            'hard',
          ],
          [
            'What does a function return when it has no return statement?',
            ['None', '0', 'An empty string', 'It raises an error'],
            'Python returns None when the end of a function is reached.',
            'easy',
          ],
          [
            'Inside def f(*args), what is args?',
            ['A tuple', 'A list', 'A dictionary', 'A string'],
            'Extra positional arguments are collected in a tuple.',
            'medium',
          ],
          [
            'What is (lambda x: x * 2)(4)?',
            ['8', '4', '16', 'A function object'],
            'The lambda is called at once with the value 4.',
            'easy',
          ],
          [
            'fs = [lambda: i for i in range(3)]. What does fs[0]() return?',
            ['2', '0', '3', 'An error is raised'],
            'All three functions look up i when called, and by then i is 2.',
            'hard',
          ],
          [
            'Which keyword lets an inner function assign to a variable of the enclosing function?',
            ['nonlocal', 'global', 'static', 'outer'],
            'global refers to the module level, nonlocal to the enclosing function.',
            'medium',
          ],
          [
            'What does print([3, 1, 2].sort()) show?',
            ['None', '[1, 2, 3]', '[3, 1, 2]', 'An error is raised'],
            'sort changes the list in place and returns None. sorted() returns a new list.',
            'medium',
          ],
        ],
      },
      {
        name: 'Object-Oriented Python',
        note: `A class is a description of the data and behaviour that its objects will have.
An instance is one object created from a class.
Inheritance is a way for a class to take over the attributes and methods of another class.
A class attribute is a variable stored on the class and shared by all of its instances.
A property is a method that is read like an ordinary attribute.

The method __init__ sets up a new instance. Its first parameter, self, is the instance being set up. The function super gives access to the methods of the parent class.

A class attribute that holds a list is shared. If one instance appends to it, all others see the change. Create the list in __init__ when each instance needs its own.`,
        q: [
          [
            'What does self refer to inside a method?',
            ['The instance the method was called on', 'The class itself', 'The parent class', 'The current module'],
            'Python passes the instance as the first argument.',
            'easy',
          ],
          [
            'class Dog: tricks = []. Two dogs each run self.tricks.append(...). What happens?',
            ['Both share one list', 'Each has its own list', 'An error is raised', 'The second append is ignored'],
            'tricks belongs to the class, and append changes that one shared object.',
            'hard',
          ],
          [
            'Which method is run to set up a new object?',
            ['__init__', '__str__', '__main__', '__call__'],
            '__init__ receives the arguments given to the class.',
            'easy',
          ],
          [
            'What does super().__init__() do?',
            [
              "Runs the parent class's __init__",
              'Creates a second object',
              'Deletes the parent class',
              'Makes the class abstract',
            ],
            'This lets the parent set up its share of the instance.',
            'medium',
          ],
          [
            'class A: pass; class B(A): pass; class C(A): pass; class D(B, C): pass. Where does Python look right after D and B?',
            ['C', 'A', 'object', 'D again'],
            'The method resolution order is D, B, C, A, object. A parent comes after all of its children.',
            'hard',
          ],
          [
            'Which decorator makes a method readable like an attribute?',
            ['@property', '@staticmethod', '@classmethod', '@attribute'],
            'You then write circle.area instead of circle.area().',
            'easy',
          ],
          [
            'Which method decides what print(obj) shows?',
            ['__str__', '__len__', '__print__', '__eq__'],
            'print calls str() on the object, which uses __str__.',
            'easy',
          ],
        ],
      },
      {
        name: 'Files and Exceptions',
        note: `An exception is a signal that something went wrong while the program was running.
A context manager is an object that sets something up before a with block and cleans it up afterwards.
A traceback is a report showing the chain of calls that led to an error.
A finally block is code that runs whether or not an exception was raised.

Opening a file with the with statement closes it even if the code inside fails. Mode "w" empties an existing file at once, "a" adds to the end, and "x" refuses to open a file that already exists.

Catch the narrowest exception that fits. A bare except also hides spelling mistakes in your own code and even stops Ctrl+C from working. The else part of a try statement runs only when no exception was raised.`,
        q: [
          [
            'What does open("log.txt", "w") do when the file already has content?',
            ['Empties the file', 'Adds to the end', 'Raises an error', 'Opens it read-only'],
            'Mode w cuts the file to zero length when opening it. Use a to append.',
            'medium',
          ],
          [
            'Why is with open(...) preferred to a plain open(...)?',
            ['The file is closed even after an error', 'It reads faster', 'It locks the file', 'It creates a backup'],
            'The context manager closes the file when the block ends, for whatever reason.',
            'easy',
          ],
          [
            'Which exception does int("abc") raise?',
            ['ValueError', 'TypeError', 'KeyError', 'SyntaxError'],
            'The type is right, a string, but its value cannot be converted.',
            'easy',
          ],
          [
            'When does the else part of a try statement run?',
            ['When no exception was raised', 'When an exception was raised', 'Always', 'When finally is missing'],
            'It holds code that depends on success but should not be guarded by except.',
            'medium',
          ],
          [
            'def f(): try: return 1; finally: return 2. What does f() return?',
            ['2', '1', 'None', '(1, 2)'],
            'finally runs before the function really leaves, and its return replaces the earlier one.',
            'hard',
          ],
          [
            'Which block runs whether or not an exception was raised?',
            ['finally', 'else', 'except', 'raise'],
            'It is the place for cleaning up.',
            'easy',
          ],
          [
            'Which mode fails if the file already exists?',
            ['x', 'w', 'a', 'r'],
            'x means exclusive creation.',
            'medium',
          ],
        ],
      },
    ],
  },
];

// Waiting in the review queue, so reviewers can try approval at once. One has a deliberate mistake to catch.
export const PENDING = [
  {
    topic: 'Normalisation',
    difficulty: 'medium',
    text: 'Which dependency is removed when moving a design from second to third normal form?',
    options: ['Transitive dependency', 'Partial dependency', 'Join dependency', 'Multivalued dependency'],
    correct: 0,
    explanation: 'Third normal form does not allow a non-key column to depend on another non-key column.',
    quote:
      'Third normal form is a design in second normal form where no non-key column depends on another non-key column.',
    verified: true,
  },
  {
    topic: 'Transactions',
    difficulty: 'easy',
    text: 'What does isolation guarantee?',
    options: [
      'Committed data survives a crash',
      "Transactions do not see each other's unfinished work",
      'All statements take effect or none do',
      'Every table has a primary key',
    ],
    correct: 0,
    explanation: 'Isolation keeps transactions that run together from seeing unfinished changes.',
    quote: 'Isolation protects committed data from being lost.',
    verified: false,
  },
  {
    topic: 'Indexing',
    difficulty: 'medium',
    text: 'When is a covering index most useful?',
    options: [
      'When a table has no primary key',
      'When rows are inserted very often',
      'When a query needs only columns held in the index',
      'When a column has only two values',
    ],
    correct: 2,
    explanation: 'The database can answer from the index alone, without reading the table.',
    quote: 'A covering index is an index that holds every column a query needs, so the table itself is not read.',
    verified: true,
  },
];

/** Questions with several right answers or a number, for the lab quiz. The last one of each course is for practice. */
export const MORE = {
  CS301: [
    [
      'SQL Queries and Joins',
      'multi',
      'Which of these statements change the rows of a table?',
      ['UPDATE', 'SELECT', 'DELETE', 'INSERT', 'EXPLAIN'],
      [0, 2, 3],
      'SELECT and EXPLAIN only read.',
      'easy',
    ],
    [
      'SQL Queries and Joins',
      'number',
      'Table `authors` has 4 rows and table `books` has 6. How many rows does this return?\n```\nSELECT *\nFROM authors CROSS JOIN books;\n```',
      [],
      { value: 24, within: 0 },
      'A cross join pairs every row of one table with every row of the other: 4 × 6.',
      'medium',
    ],
    [
      'Transactions',
      'multi',
      'Which of these are part of ACID?',
      ['Atomicity', 'Availability', 'Isolation', 'Durability', 'Indexing'],
      [0, 2, 3],
      'The fourth one is consistency.',
      'easy',
    ],
    [
      'Indexing',
      'number',
      'A B-tree index has 3 levels and is not in memory. One more read fetches the row itself. How many page reads does one lookup need?',
      [],
      { value: 4, within: 0 },
      'One page for each level and one for the row.',
      'hard',
    ],
    [
      'Normalisation',
      'single',
      'A table in third normal form is also in second normal form.',
      ['True', 'False'],
      0,
      'Each normal form includes the ones before it.',
      'easy',
    ],
    [
      'Normalisation',
      'multi',
      'Which problems does normalisation reduce?',
      ['The same fact stored twice', 'Updates that miss a row', 'Slow disks', 'Facts lost when a row is deleted'],
      [0, 1, 3],
      'It arranges facts. It does not change the hardware.',
      'medium',
    ],
  ],
  CS302: [
    [
      'CPU Scheduling',
      'number',
      'Three jobs arrive together and run first come, first served for 6, 3 and 9 ms. What is the average waiting time in ms?',
      [],
      { value: 5, within: 0.01 },
      'They wait 0, 6 and 9 ms, which is 15 ms over 3 jobs.',
      'medium',
    ],
    [
      'Synchronisation',
      'multi',
      'Which conditions have to hold together for a deadlock?',
      ['Mutual exclusion', 'Hold and wait', 'Starvation', 'No preemption', 'Circular wait'],
      [0, 1, 3, 4],
      'Breaking any one of the four prevents it. Starvation is another problem.',
      'medium',
    ],
    [
      'Memory Management',
      'number',
      'Pages have 4 KB. How many pages does a process of 18 KB need?',
      [],
      { value: 5, within: 0 },
      '18 / 4 is 4.5, and a page cannot be given in halves.',
      'easy',
    ],
    [
      'Processes and Threads',
      'multi',
      'What do the threads of one process share?',
      ['The heap', 'The stack', 'Open files', 'The program counter'],
      [0, 2],
      'Each thread has its own stack and program counter.',
      'medium',
    ],
    [
      'Processes and Threads',
      'single',
      'A crash in one process can overwrite the memory of another one.',
      ['True', 'False'],
      1,
      'Each process has its own address space.',
      'easy',
    ],
    [
      'CPU Scheduling',
      'multi',
      'Which of these schedulers can take the CPU away from a running job?',
      ['Round robin', 'First come, first served', 'Shortest remaining time first'],
      [0, 2],
      'First come, first served lets each job finish.',
      'medium',
    ],
  ],
  CS210: [
    [
      'Data Types',
      'number',
      'What does this print?\n```\nx = [1, 2, 3, 4, 5]\nprint(sum(x[1:4]))\n```',
      [],
      { value: 9, within: 0 },
      'The slice has the items at 1, 2 and 3, which are 2, 3 and 4.',
      'easy',
    ],
    [
      'Data Types',
      'multi',
      'Which of these types can be changed after creation?',
      ['list', 'tuple', 'dict', 'str', 'set'],
      [0, 2, 4],
      'Tuples and strings stay as they are.',
      'easy',
    ],
    [
      'Functions',
      'number',
      'What does `f(3)` return?\n```\ndef f(n):\n    return 1 if n == 0 else n * f(n - 1)\n```',
      [],
      { value: 6, within: 0 },
      '3 × 2 × 1 × 1.',
      'medium',
    ],
    [
      'Files and Exceptions',
      'multi',
      'Which blocks run when no exception is raised?',
      ['try', 'except', 'else', 'finally'],
      [0, 2, 3],
      'Only except waits for an exception.',
      'medium',
    ],
    [
      'Object-Oriented Python',
      'single',
      '`__init__` creates the object and returns it.',
      ['True', 'False'],
      1,
      'It fills an object that exists already, and returns nothing.',
      'hard',
    ],
    [
      'Functions',
      'multi',
      'Which calls are allowed for `def g(a, b=2)`?',
      ['g(1)', 'g(1, 3)', 'g(b=3)', 'g(a=1, b=3)'],
      [0, 1, 3],
      'The parameter a has no default, so it must be given.',
      'medium',
    ],
  ],
};
/** Hand-ins that read like students wrote them. In each course the first and the last one are the same work. */
export const HANDED = {
  CS301: [
    'For the join I list each customer with the orders from the last month, joined on customer_id. An index on orders(customer_id) helps, because without it the database reads the whole order table for every customer. The aggregate counts orders per product, so an index on order_items(product_id) lets it group without sorting first. The subquery finds products that were never sold, and the same index answers that as well.',
    'My first query joins books and loans to see who has which book. I would index loans.book_id. The second one uses AVG on the price for each category. I do not think an index helps there since every row is needed anyway. The third one asks for customers above the average spending with a subquery in WHERE.',
  ],
  CS302: [
    'The printer is held by one process while it waits for the scanner, and another process holds the scanner while it waits for the printer. So hold and wait is true, and together with the circular wait it blocks both of them for ever. I remove hold and wait: each process has to ask for the printer and the scanner in one request, and it gets both or none of them.',
    'I think the condition is no preemption, because nobody can take the printer away from a process that has it. If the system takes it back after ten seconds and gives it to the next one, the ring is broken. The job that lost it starts again later.',
  ],
  CS210: [
    'I put the open call into a try block and catch FileNotFoundError, then print which file is missing and leave with exit code 1. For the empty file I check whether the list of words has any items before counting. If it is empty the program says that there is nothing to count. I tested it with a missing path, an empty file and the normal text.',
    'The program first asks os.path.exists and prints a message if the file is not there. For an empty file the Counter is empty, so I show "no words found". I also strip punctuation now because "the," and "the" were two words before.',
  ],
};
